const STORAGE_KEY = "custom-cards-sim-luffy-only-v1";
const SAVED_DECKS_KEY = "custom-cards-sim-luffy-only-saved-decks-v1";
// When on, the deck builder lifts the 50-card main-deck cap so you can build
// decks with more (or fewer) than 50 cards. Fewer than 50 already works; this
// only removes the "can't add past 50" block. Persisted across sessions.
const ALLOW_ANY_DECK_SIZE_KEY = "custom-cards-allow-any-deck-size-v1";
function allowAnyDeckSize() {
  try { return localStorage.getItem(ALLOW_ANY_DECK_SIZE_KEY) === "1"; } catch (e) { return false; }
}
function deckSizeCap() { return allowAnyDeckSize() ? Infinity : 50; }
const CUSTOM_CARDS_KEY = "custom-cards-sim-imported-cards-v1";
const PROJECT_CARDS_API = "/api/project-cards";
const CARD_FILES = [
  { path: "data/cards/leaders.json", category: "leader" },
  { path: "data/cards/characters.json", category: "character" },
  { path: "data/cards/events.json", category: "event" },
  { path: "data/cards/stages.json", category: "stage" },
  { path: "data/cards/custom-project-cards.json", optional: true, projectCards: true }
];
// Card collections (sets/groups). Every card belongs to exactly one. The named
// groups are fixed; anything that doesn't fit lands in "everything-else". All
// cards that predate this feature (bundled + previously-shared) default to
// Goldrush717's Bleach - see COLLECTION_DEFAULT and normalizeCard.
// The shipped defaults. Users can add more (and override these) at runtime - see
// loadCollections / saveCollection. The live list is CARD_COLLECTIONS below.
// The built-in collection catalog now lives in js/cards/cardCollections.js
// (loaded before this file) so the multiplayer draft-pool picker can share the
// exact same list. Fall back to an inline copy if that script didn't load.
const BUILTIN_COLLECTIONS = (typeof window !== "undefined" && window.BUILTIN_COLLECTIONS) || [
  // The full official One Piece TCG card list, pulled live from a public API and
  // hotlinked (no Firebase storage used). Read-only: not editable/deletable.
  { slug: "official-op", name: "Official One Piece TCG", official: true },
  { slug: "golds-bleach", name: "Goldrush717's Bleach", image: "images/basic/golds-bleach-set.jpg" },
  { slug: "strixs-set", name: "Strix's Set" },
  { slug: "gavilanterns-deltarune", name: "Gavilantern's Deltarune" },
  { slug: "rins-jojos", name: "Rin's Jojo's" },
  { slug: "pigs-jjk", name: "Pig's JJk", image: "images/basic/750341.jpg.webp" },
  { slug: "ravens-jjk", name: "Raven's JJk" },
  { slug: "malices-cards", name: "Malice's cards" },
  { slug: "midevilgmers-cards", name: "Midevilgmer's Cards" },
  { slug: "everything-else", name: "Everything else" }
];
const COLLECTION_DEFAULT = (typeof window !== "undefined" && window.COLLECTION_DEFAULT) || "golds-bleach";
const CUSTOM_COLLECTIONS_KEY = "custom-card-collections-v1";

// ── All-Access omni leader ───────────────────────────────
// A special built-in leader that is EVERY colour and can build from EVERY
// collection at once. It lives in its own virtual "all-access" view, opened from
// a dedicated tile on the collections page, which merges every collection's
// cards into one grid. Picking it lifts the leader colour restriction entirely.
const ALL_ACCESS_COLLECTION = "all-access";
const OMNI_LEADER_NUMBER = "OMNI-999";
// Save the attached art here to give the leader its picture (any missing image
// just falls back to the generated placeholder - the card still works).
const OMNI_LEADER_IMAGE = "images/basic/omni-leader.webp";
const OMNI_LEADER_RAW = {
  id: OMNI_LEADER_NUMBER,
  cardNumber: OMNI_LEADER_NUMBER,
  name: "Ichigo & Luffy & Naruto",
  category: "leader",
  cardType: "leader",
  color: "red,green,blue,purple,black,yellow",
  colors: ["red", "green", "blue", "purple", "black", "yellow"],
  cost: "",
  life: 5,
  power: 5000,
  attribute: "Ranged",
  effect: "This Leader is treated as a card with all card names, types, and attributes according to the rules.",
  image: OMNI_LEADER_IMAGE,
  collection: ALL_ACCESS_COLLECTION,
  omniLeader: true,
  imported: false,
  copyLimit: 1
};
function getOmniLeaderCard() {
  return normalizeCard(OMNI_LEADER_RAW, "leader");
}

// The LIVE collection list = built-ins + user-created ones (which may also
// override a built-in's name/image). Rebuilt by applyCustomCollections. Kept as
// a mutable array so every reader (picker, selects, normalize) sees new ones.
let CARD_COLLECTIONS = [...BUILTIN_COLLECTIONS];
// Collections their owner deleted. Built-ins are hard-coded above, so these hide them.
let deletedCollectionSlugs = new Set();
// Never deletable: the official list, the fallback bucket and the all-collections view.
const UNDELETABLE_COLLECTIONS = ["official-op", "everything-else", "all-access"];

// Merge a set of custom collections over the built-ins. Matching slugs override
// name/image; new slugs are inserted just before "everything-else" so that stays
// last. Called on load and after any add/edit.
function applyCustomCollections(customList) {
  const bySlug = new Map(BUILTIN_COLLECTIONS.map(entry => [entry.slug, { ...entry }]));
  (customList || []).forEach(entry => {
    const slug = String(entry.slug || "").trim();
    if (!slug) return;
    const existing = bySlug.get(slug) || { slug };
    bySlug.set(slug, {
      slug,
      name: entry.name || existing.name || slug,
      image: entry.image ?? existing.image ?? "",
      // Who owns this collection and which usernames may edit its cards even
      // though they didn't create them (see isCollectionEditor).
      ownerUid: entry.ownerUid ?? existing.ownerUid ?? "",
      editors: Array.isArray(entry.editors) ? entry.editors
        : (Array.isArray(existing.editors) ? existing.editors : []),
      coOwners: Array.isArray(entry.coOwners) ? entry.coOwners
        : (Array.isArray(existing.coOwners) ? existing.coOwners : [])
    });
  });

  deletedCollectionSlugs.forEach(slug => { if (!UNDELETABLE_COLLECTIONS.includes(slug)) bySlug.delete(slug); });

  const everythingElse = bySlug.get("everything-else");
  bySlug.delete("everything-else");
  CARD_COLLECTIONS = [...bySlug.values()];
  if (everythingElse) CARD_COLLECTIONS.push(everythingElse);
}

// User-added collections stored in this browser (fallback / offline copy).
function loadLocalCustomCollections() {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_COLLECTIONS_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveLocalCustomCollections(list) {
  try {
    localStorage.setItem(CUSTOM_COLLECTIONS_KEY, JSON.stringify(list));
  } catch (error) {
    console.warn("Could not save collections locally:", error);
  }
}

// Load custom collections from the shared library (with a local fallback) and
// merge them into the live list. Safe to call before the card pool loads so a
// card's collection slug resolves correctly.
async function loadCollections() {
  let shared = [];
  try {
    const library = await getCardLibrary();
    if (library?.loadSharedCollections) {
      shared = await library.loadSharedCollections();
    }
  } catch (error) {
    console.warn("Shared collections unavailable:", error);
  }

  try {
    const library = await getCardLibrary();
    if (library?.deletedCollectionSlugs) deletedCollectionSlugs = new Set(library.deletedCollectionSlugs());
  } catch (_) { /* keep what we had */ }

  const local = loadLocalCustomCollections().filter(entry => !deletedCollectionSlugs.has(entry.slug));
  // Shared wins over local for the same slug; keep any purely-local ones too.
  const merged = new Map(local.map(entry => [entry.slug, entry]));
  shared.forEach(entry => merged.set(entry.slug, entry));

  customCollections = [...merged.values()];
  applyCustomCollections(customCollections);
}

// The user-created / user-edited collections currently in memory (upserted by
// saveCollection). Persisted locally and to the shared library.
let customCollections = [];

// Create or update a collection (name + optional cover image), then refresh the
// picker and the collection dropdowns. Writes to the shared library so everyone
// gets it, with a local fallback when the library is unreachable.
async function saveCollection({ slug, name, image, editors, ownerUid, coOwners }) {
  const prior = customCollections.find(c => c.slug === String(slug || "").trim())
    || CARD_COLLECTIONS.find(c => c.slug === String(slug || "").trim());
  const entry = {
    slug: String(slug || "").trim(),
    name: String(name || slug || "").trim(),
    image: String(image || ""),
    // Owner: set explicitly (create / transfer) or preserved.
    ownerUid: ownerUid !== undefined ? ownerUid : (prior?.ownerUid || ""),
    // Usernames (lowercased) allowed to edit this collection's cards.
    editors: Array.isArray(editors) ? editors
      : (Array.isArray(prior?.editors) ? prior.editors : []),
    // Co-owners (usernames) — like editors for card access; managed by the owner.
    coOwners: Array.isArray(coOwners) ? coOwners
      : (Array.isArray(prior?.coOwners) ? prior.coOwners : [])
  };
  if (!entry.slug) return;
  // Making a collection again under a deleted one's name brings it back.
  deletedCollectionSlugs.delete(entry.slug);

  const index = customCollections.findIndex(c => c.slug === entry.slug);
  if (index === -1) customCollections.push(entry);
  else customCollections[index] = entry;

  applyCustomCollections(customCollections);
  saveLocalCustomCollections(customCollections);

  try {
    const library = await getCardLibrary();
    if (library?.saveSharedCollection) await library.saveSharedCollection(entry);
  } catch (error) {
    console.warn("Collection not saved to shared library:", error);
    toast(isPermissionDenied(error)
      ? "Only this collection's owner can change it."
      : "Saved on this device only — shared library unreachable");
  }

  populateCollectionSelects();
  renderCardGrid();
}

function collectionSlugFromName(name) {
  const base = String(name || "").trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "collection";
  let slug = base;
  let n = 2;
  while (CARD_COLLECTIONS.some(entry => entry.slug === slug) || deletedCollectionSlugs.has(slug)) {
    slug = `${base}-${n++}`;
  }
  return slug;
}

function collectionName(slug) {
  if (slug === ALL_ACCESS_COLLECTION) return "All Collections";
  return CARD_COLLECTIONS.find(entry => entry.slug === slug)?.name || "Everything else";
}

function normalizeCollectionSlug(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return COLLECTION_DEFAULT;
  // The virtual all-access view isn't a real collection tile, but its leader
  // stores this slug - preserve it so the leader stays out of every real set.
  if (text === ALL_ACCESS_COLLECTION) return ALL_ACCESS_COLLECTION;
  const direct = CARD_COLLECTIONS.find(entry => entry.slug === text);
  if (direct) return direct.slug;
  // Allow matching by display name too (older imports may have stored the name).
  const byName = CARD_COLLECTIONS.find(entry => entry.name.toLowerCase() === text);
  return byName ? byName.slug : "everything-else";
}

// ── Alt art ──────────────────────────────────────────────
// A card can carry several extra images (altArts). Which one a player SEES is a
// per-device preference keyed by card number: an INDEX into the art cycle
// [default, ...altArts]. 0 (or absent) = the default art. Each player cycles
// their own art without changing the card for everyone. (Legacy prefs stored a
// boolean `true` for "show the one alt art" - that's read as index 1.)
const ALT_ART_PREFS_KEY = "custom-cards-alt-art-prefs-v1";
function getAltArtPrefs() {
  try { return JSON.parse(localStorage.getItem(ALT_ART_PREFS_KEY) || "{}") || {}; }
  catch { return {}; }
}
// Every artwork for a card, default first, then its alt arts (deduped, no blanks).
function cardArtList(card) {
  const main = card?.imageUrl || card?.image || "";
  const alts = Array.isArray(card?.altArts)
    ? card.altArts
    : (card?.altArt ? [card.altArt] : []);
  return [...new Set([main, ...alts].filter(Boolean))];
}
// Total number of arts a card has (main + alts). Works for LIGHT pool cards too,
// whose alt images aren't in memory - they carry `__altCount` so the alt-art
// cycle button still appears and cycles the right number of arts.
function cardArtCount(card) {
  const listLen = cardArtList(card).length;
  const hasMain = card && (card.imageUrl || card.image || card.__cachedImg);
  // The list can hold just the main picture (a link) while the alts are still
  // fetched on demand (__altCount) - count both, or the alt-art button vanishes.
  return Math.max(listLen, (hasMain ? 1 : 0) + (Number(card && card.__altCount) || 0));
}
// The art index this player has selected for a card, clamped to what exists.
function altArtIndexFor(card) {
  const key = card?.cardNumber || card?.id;
  if (!key) return 0;
  const raw = getAltArtPrefs()[key];
  let idx = raw === true ? 1 : (Number(raw) || 0);   // legacy boolean = first alt
  const count = cardArtCount(card);
  if (!Number.isInteger(idx) || idx < 0 || idx >= count) idx = 0;
  return idx;
}
function isAltArtPreferred(card) {
  return altArtIndexFor(card) > 0;
}
// Advance to the next artwork, wrapping past the last back to the default.
function cycleAltArtPref(card) {
  const key = card?.cardNumber || card?.id;
  if (!key) return;
  const count = cardArtCount(card);
  if (count <= 1) return;
  const prefs = getAltArtPrefs();
  const next = (altArtIndexFor(card) + 1) % count;
  if (next === 0) delete prefs[key]; else prefs[key] = next;
  try { localStorage.setItem(ALT_ART_PREFS_KEY, JSON.stringify(prefs)); } catch {}
  syncPush(ALT_ART_PREFS_KEY);
}
// The image a card should display for THIS player (their selected art). When the
// selected alt isn't in memory (light pool card) this is "" so the caller fetches
// it with resolveCardImageUrl - falling back to the main art made hover previews
// show the default art while the tile showed the alt.
function preferredCardImageUrl(card) {
  const idx = altArtIndexFor(card);
  const list = cardArtList(card);
  if (list[idx]) return list[idx];
  if (idx > 0) return (card?.__storageKey && artMemGet(`${card.__storageKey}#${idx}`)) || "";
  return card.imageUrl;
}

const CARD_BACK_IMAGE = "images/basic/card-back-custom.png";
const DON_CARD_IMAGE = "images/basic/don-card-custom.png";
const DON_DECK_IMAGE = "images/basic/don-deck-custom.png";
const IMPORT_IMAGE_MAX_WIDTH = 760;
const IMPORT_IMAGE_MAX_HEIGHT = 1064;
const IMPORT_IMAGE_QUALITY = 0.84;

function initialView() {
  const params = new URLSearchParams(window.location.search);
  // An invite link (?join=CODE) or a room link (?room=CODE) opens Multiplayer.
  // (A Draft Battle URL also carries ?room=, but it takes over the page itself.)
  if (params.get("draft") !== "1" && (params.get("join") || params.get("room"))) return "multiplayer";
  const requestedView = params.get("view");
  // A tournament link (?t=<id>) opens the Tournaments tab on that tournament.
  if (!requestedView && params.get("t")) return "tournaments";
  return ["home", "builder", "game", "settings", "multiplayer", "tournaments", "players"].includes(requestedView) ? requestedView : "home";
}

const state = {
  cards: [],
  // True until the first card-pool load finishes, so the collection screen can
  // show a "Loading…" message instead of an empty grid / "0 cards".
  cardsLoading: true,
  // True while the shared library is still downloading in the background after
  // the bundled cards have already painted. Lets the picker say "syncing" instead
  // of looking like a user's uploaded cards vanished.
  sharedSyncing: false,
  leaderId: "",
  // Dual Leader format: when on, the deck has TWO leaders and may use cards from
  // BOTH their colour pools (union). leaderId2 is the second leader.
  dualLeader: false,
  leaderId2: "",
  // Unrestricted (v304): this deck may use cards of ANY colour, whatever the
  // leader's colours are. Saved with the deck, like Dual Leader.
  unrestricted: false,
  deck: {},
  // Token types this deck makes available in game. Deliberately a separate list
  // from `deck` so tokens never count toward the 50-card main deck, have no copy
  // limit, and are entirely optional. Only the TYPES are chosen here - how many
  // copies exist during a match is decided at the table, not in the builder.
  tokens: [],
  // Cards set to START already in play instead of shuffled into the deck. One
  // entry per copy: { id, zone }, zone being characters/stage/trash/life/hand.
  // At match start the game pulls these out of the built deck into their zones.
  startingCards: [],
  deckName: "",
  activeView: initialView(),
  game: null,
  practiceDecks: {
    player: "current",
    opponent: "current"
  },
  // Dual Leader decks: which leader ("1" or "2") supplies the stats (life + power)
  // for each board. Ignored for normal decks.
  practiceStats: {
    player: "1",
    opponent: "1"
  },
  searchMode: "AND",
  sortField: "number",
  rotationOnly: false,
  searchRenderTimer: null,
  editingCardId: "",
  creationImageData: "",
  // Which collection the card browser is showing. null = show the collection
  // picker screen instead of the card grid.
  activeCollection: null
};

const el = {
  viewButtons: document.querySelectorAll("[data-view]"),
  viewPanels: document.querySelectorAll("[data-view-panel]"),
  navTabs: document.querySelectorAll(".nav-tab"),
  homeLeader: document.querySelector("#homeLeader"),
  homeDeckCount: document.querySelector("#homeDeckCount"),
  homePoolCount: document.querySelector("#homePoolCount"),
  leaderTotal: document.querySelector("#leaderTotal"),
  characterTotal: document.querySelector("#characterTotal"),
  eventTotal: document.querySelector("#eventTotal"),
  stageTotal: document.querySelector("#stageTotal"),
  deckTitle: document.querySelector("#deckTitle"),
  deckName: document.querySelector("#deckName"),
  deckCount: document.querySelector("#deckCount"),
  deckCountCap: document.querySelector("#deckCountCap"),
  allowAnyDeckSize: document.querySelector("#allowAnyDeckSize"),
  deckWarnings: document.querySelector("#deckWarnings"),
  leaderSlot: document.querySelector("#leaderSlot"),
  leaderSlot2: document.querySelector("#leaderSlot2"),
  dualLeaderToggle: document.querySelector("#dualLeaderToggle"),
  unrestrictedToggle: document.querySelector("#unrestrictedToggle"),
  deckList: document.querySelector("#deckList"),
  exportDeck: document.querySelector("#exportDeck"),
  exportDeckImage: document.querySelector("#exportDeckImage"),
  copyDeckImage: document.querySelector("#copyDeckImage"),
  printDeck: document.querySelector("#printDeck"),
  importDeck: document.querySelector("#importDeck"),
  deckSharePanel: document.querySelector("#deckSharePanel"),
  deckShareTitle: document.querySelector("#deckShareTitle"),
  deckShareText: document.querySelector("#deckShareText"),
  deckShareCopy: document.querySelector("#deckShareCopy"),
  deckShareLoad: document.querySelector("#deckShareLoad"),
  closeDeckShare: document.querySelector("#closeDeckShare"),
  cardGrid: document.querySelector("#cardGrid"),
  builderHoverPreview: document.querySelector("#builderHoverPreview"),
  builderHoverPreviewImg: document.querySelector("#builderHoverPreviewImg"),
  filteredCount: document.querySelector("#filteredCount"),
  collectionHint: document.querySelector("#collectionHint"),
  collectionPicker: document.querySelector("#collectionPicker"),
  collectionBack: document.querySelector("#collectionBack"),
  collectionEdit: document.querySelector("#collectionEdit"),
  collectionGuessTypes: document.querySelector("#collectionGuessTypes"),
  viewAllToggle: document.querySelector("#viewAllToggle"),
  collectionHeading: document.querySelector("#collectionHeading"),
  collectionCountPill: document.querySelector("#collectionCountPill"),
  searchInput: document.querySelector("#searchInput"),
  filterQuick: document.querySelector("#filterQuick"),
  categoryFilter: document.querySelector("#categoryFilter"),
  colorFilter: document.querySelector("#colorFilter"),
  setFilter: document.querySelector("#setFilter"),
  costFilter: document.querySelector("#costFilter"),
  powerFilter: document.querySelector("#powerFilter"),
  counterFilter: document.querySelector("#counterFilter"),
  rarityFilter: document.querySelector("#rarityFilter"),
  blockFilter: document.querySelector("#blockFilter"),
  clearSearch: document.querySelector("#clearSearch"),
  runSearch: document.querySelector("#runSearch"),
  showSearchTips: document.querySelector("#showSearchTips"),
  closeSearchTips: document.querySelector("#closeSearchTips"),
  searchTipsDialog: document.querySelector("#searchTipsDialog"),
  openCardImport: document.querySelector("#openCardImport"),
  closeCardImport: document.querySelector("#closeCardImport"),
  cardImportDialog: document.querySelector("#cardImportDialog"),
  cardImportForm: document.querySelector("#cardImportForm"),
  importImage: document.querySelector("#importImage"),
  importCardNumber: document.querySelector("#importCardNumber"),
  importName: document.querySelector("#importName"),
  importCategory: document.querySelector("#importCategory"),
  importColors: document.querySelector("#importColors"),
  importCost: document.querySelector("#importCost"),
  importPower: document.querySelector("#importPower"),
  importCounter: document.querySelector("#importCounter"),
  importAttribute: document.querySelector("#importAttribute"),
  importTypes: document.querySelector("#importTypes"),
  importRarity: document.querySelector("#importRarity"),
  importKeywords: document.querySelector("#importKeywords"),
  importEffectText: document.querySelector("#importEffectText"),
  importStatus: document.querySelector("#importStatus"),
  clearImportedCards: document.querySelector("#clearImportedCards"),
  saveDeck: document.querySelector("#saveDeck"),
  startPracticeTop: document.querySelector("#startPracticeTop"),
  quickBuild: document.querySelector("#quickBuild"),
  clearDeckHome: document.querySelector("#clearDeckHome"),
  autoFillDeck: document.querySelector("#autoFillDeck"),
  clearDeck: document.querySelector("#clearDeck"),
  resetFilters: document.querySelector("#resetFilters"),
  saveDeckMini: document.querySelector("#saveDeckMini"),
  savedDecksTab: document.querySelector("#savedDecksTab"),
  savedDecksPanel: document.querySelector("#savedDecksPanel"),
  closeSavedDecks: document.querySelector("#closeSavedDecks"),
  savedDeckList: document.querySelector("#savedDeckList"),
  savedDecksSort: document.querySelector("#savedDecksSort"),
  newDeckFolder: document.querySelector("#newDeckFolder"),
  cardCreationTab: document.querySelector("#cardCreationTab"),
  cardCreationPanel: document.querySelector("#cardCreationPanel"),
  closeCardCreation: document.querySelector("#closeCardCreation"),
  donDeckTab: document.querySelector("#donDeckTab"),
  donDeckPanel: document.querySelector("#donDeckPanel"),
  closeDonDeck: document.querySelector("#closeDonDeck"),
  importDonDeck: document.querySelector("#importDonDeck"),
  addDonCardBtn: document.querySelector("#addDonCardBtn"),
  addDonCardForm: document.querySelector("#addDonCardForm"),
  donCardName: document.querySelector("#donCardName"),
  donCardArtUrl: document.querySelector("#donCardArtUrl"),
  donCardArtImage: document.querySelector("#donCardArtImage"),
  cancelAddDonCard: document.querySelector("#cancelAddDonCard"),
  donCardStatus: document.querySelector("#donCardStatus"),
  donDeckEditId: document.querySelector("#donDeckEditId"),
  donDeckName: document.querySelector("#donDeckName"),
  donDeckCount: document.querySelector("#donDeckCount"),
  saveDonDeck: document.querySelector("#saveDonDeck"),
  clearDonDeckBuild: document.querySelector("#clearDonDeckBuild"),
  cancelDonDeckEdit: document.querySelector("#cancelDonDeckEdit"),
  donDeckStatus: document.querySelector("#donDeckStatus"),
  donDeckCurrent: document.querySelector("#donDeckCurrent"),
  donCardPool: document.querySelector("#donCardPool"),
  donDeckList: document.querySelector("#donDeckList"),
  cardCreationForm: document.querySelector("#cardCreationForm"),
  creationImage: document.querySelector("#creationImage"),
  creationImageUrl: document.querySelector("#creationImageUrl"),
  creationAddAltArt: document.querySelector("#creationAddAltArt"),
  creationAltArtList: document.querySelector("#creationAltArtList"),
  creationCardNumber: document.querySelector("#creationCardNumber"),
  creationName: document.querySelector("#creationName"),
  creationCategory: document.querySelector("#creationCategory"),
  creationCollection: document.querySelector("#creationCollection"),
  creationColors: document.querySelector("#creationColors"),
  creationCost: document.querySelector("#creationCost"),
  creationPower: document.querySelector("#creationPower"),
  creationCounter: document.querySelector("#creationCounter"),
  creationAttribute: document.querySelector("#creationAttribute"),
  creationTypes: document.querySelector("#creationTypes"),
  creationRarity: document.querySelector("#creationRarity"),
  creationCopyLimit: document.querySelector("#creationCopyLimit"),
  creationKeywords: document.querySelector("#creationKeywords"),
  creationEffectText: document.querySelector("#creationEffectText"),
  creationStatus: document.querySelector("#creationStatus"),
  scanProgress: document.querySelector("#scanProgress"),
  scanProgressFill: document.querySelector("#scanProgressFill"),
  scanProgressLabel: document.querySelector("#scanProgressLabel"),
  clearCreationForm: document.querySelector("#clearCreationForm"),
  creationImagePreview: document.querySelector("#creationImagePreview"),
  creationTitle: document.querySelector("#creationTitle"),
  creationSubtitle: document.querySelector("#creationSubtitle"),
  creationTabs: document.querySelector("#creationTabs"),
  creationBasicDone: document.querySelector("#creationBasicDone"),
  creationDraftBanner: document.querySelector("#creationDraftBanner"),
  creationDraftText: document.querySelector("#creationDraftText"),
  creationDraftContinue: document.querySelector("#creationDraftContinue"),
  creationDraftDiscard: document.querySelector("#creationDraftDiscard"),
  creationFileName: document.querySelector("#creationFileName"),
  creationCategorySeg: document.querySelector("#creationCategorySeg"),
  creationCostLabel: document.querySelector("#creationCostLabel"),
  creationDetailsHint: document.querySelector("#creationDetailsHint"),
  creationTypeBox: document.querySelector("#creationTypeBox"),
  creationTypeTags: document.querySelector("#creationTypeTags"),
  creationTypeInput: document.querySelector("#creationTypeInput"),
  creationTypeList: document.querySelector("#creationTypeList"),
  creationSummary: document.querySelector("#creationSummary"),
  creationQuickEffects: document.querySelector("#creationQuickEffects"),
  creationCancel: document.querySelector("#creationCancel"),
  creationSaveBtn: document.querySelector("#creationSaveBtn"),
  creationSaveAnother: document.querySelector("#creationSaveAnother"),
  startGame: document.querySelector("#startGame"),
  drawCard: document.querySelector("#drawCard"),
  addDon: document.querySelector("#addDon"),
  passTurn: document.querySelector("#passTurn"),
  endGame: document.querySelector("#endGame"),
  phaseAction: document.querySelector("#phaseAction"),
  phaseStatus: document.querySelector("#phaseStatus"),
  gameTitle: document.querySelector("#gameTitle"),
  turnBadge: document.querySelector("#turnBadge"),
  phaseLog: document.querySelector("#phaseLog"),
  gameBoard: document.querySelector("#gameBoard"),
  gameLogMessages: document.querySelector("#gameLogMessages"),
  previewImage: document.querySelector("#previewImage"),
  previewPlaceholder: document.querySelector("#previewPlaceholder"),
  cardDialog: document.querySelector("#cardDialog"),
  cardPreview: document.querySelector("#cardPreview"),
  closePreview: document.querySelector("#closePreview")
};

function isBlockEffect(effect) {
  return Boolean(
    effect &&
    effect.system !== "customEffectV2" &&
    effect.timing &&
    Array.isArray(effect.actions)
  );
}

function isCustomEffectV2(effect) {
  return effect?.system === "customEffectV2";
}

function effectDedupeKey(effect) {
  if (!effect || typeof effect !== "object") return JSON.stringify(effect);
  const system = effect.system || effect.type || "effect";
  const id = effect.id || "";
  if (id) return `${system}:${id}`;
  return `${system}:${effect.event?.type || effect.timing?.type || ""}:${effect.generatedText || effect.text || effect.sourceText || JSON.stringify(effect)}`;
}

function dedupeEffects(effects) {
  const seen = new Set();
  const deduped = [];

  (Array.isArray(effects) ? effects : []).forEach(effect => {
    const key = effectDedupeKey(effect);
    if (seen.has(key)) return;
    seen.add(key);
    deduped.push(effect);
  });

  return deduped;
}

function dedupeCustomEffectV2(rawEffects, explicitEffects = []) {
  return dedupeEffects([
    ...(Array.isArray(explicitEffects) ? explicitEffects : []),
    ...(Array.isArray(rawEffects) ? rawEffects.filter(isCustomEffectV2) : [])
  ]);
}

function normalizeCard(raw, category) {
  const id = String(raw.id || raw.cardNumber || crypto.randomUUID());
  const cardNumber = raw.cardNumber || id;
  const setCode = String(cardNumber).split("-")[0] || "";
  const colorText = String(raw.color || raw.colors || "colorless");
  const normalizedCategory = normalizeCategory(category || raw.category || raw.cardType);
  const colors = colorText
    .split(/[,/]/)
    .map(color => color.trim().toLowerCase())
    .filter(Boolean);
  const rawEffects = dedupeEffects(Array.isArray(raw.effects) ? raw.effects : []);
  const customEffectV2 = dedupeCustomEffectV2(rawEffects, raw.customEffectV2);
  const blockEffects = Array.isArray(raw.effectBlocks)
    ? raw.effectBlocks
    : rawEffects.filter(isBlockEffect);
  const effects = rawEffects.length
    ? rawEffects
        .map(effect => effect.generatedText || effect.text || effect.sourceText)
        .filter(Boolean)
        .join("\n")
    : String(raw.effect || raw.text || "");

  // Alt arts: a card can carry several extra images players cycle through. New
  // cards store an `altArts` array; older ones stored a single `altArt` string.
  // Firebase can hand an array back as an object ({0:…,1:…}), so accept that too.
  const rawAlts = raw.altArts;
  const altArtsSource = Array.isArray(rawAlts) ? rawAlts
    : (rawAlts && typeof rawAlts === "object") ? Object.values(rawAlts)
    : (raw.altArt ? [raw.altArt] : []);
  const altArts = [...new Set(altArtsSource.map(normalizeImagePath).filter(Boolean))];

  return {
    id,
    cardNumber,
    setCode,
    block: setCode.replace(/\d.*/, "") || setCode,
    name: raw.name || "Unnamed Card",
    category: normalizedCategory,
    type: raw.type || "",
    colors: colors.length ? colors : ["colorless"],
    attribute: raw.attribute || "",
    cost: raw.cost ?? "",
    power: raw.power ?? "",
    counter: raw.counter ?? "",
    life: raw.life ?? "",
    rarity: raw.rarity || "",
    // Deck copy limit. Preserved with ?? (not ||) because 0 is the meaningful
    // value for "unlimited"; falls back to the standard 4 when a card predates
    // this option. Never left `undefined` - Firebase refuses to write undefined,
    // and that broke multiplayer match setup.
    copyLimit: raw.copyLimit ?? DEFAULT_COPY_LIMIT,
    keywords: Array.isArray(raw.keywords) ? raw.keywords : [],
    effects,
    rawEffects,
    customEffectV2,
    effectBlocks: blockEffects,
    imageUrl: normalizeImagePath(raw.image || ""),
    // Extra artworks players can cycle through (see alt-art prefs). `altArt`
    // stays as the first one for anything still reading the legacy single field.
    altArts,
    altArt: altArts[0] || "",
    // DON!! cards are shared library cards used only to build custom DON!! decks.
    // Flagged so they're kept out of the normal deck-building pool.
    donCard: Boolean(raw.donCard),
    // Which collection this card belongs to. Cards from before collections
    // existed have no value and fall back to Goldrush717's Bleach. DON!! cards
    // keep their own unregistered slug so they never inflate a real collection.
    collection: raw.donCard ? "don-cards" : normalizeCollectionSlug(raw.collection),
    // Special all-access leader: every colour, builds from every collection.
    omniLeader: Boolean(raw.omniLeader),
    effectScript: raw.effectScript || raw.script || "",
    imported: Boolean(raw.imported || raw.needsCoding),
    needsCoding: Boolean(raw.needsCoding),
    importSource: raw.importSource || null,
    effectStatus: raw.effectStatus || "",
    // Imported-card metadata. Kept as concrete values (never undefined, which
    // Firebase rejects) so JSON-imported cards preserve everything the source
    // provided and can round-trip back through the shared library unchanged.
    untapId: raw.untapId || "",
    // Ids this card had before (decks store ids - see cardForFormerId).
    formerIds: (Array.isArray(raw.formerIds) ? raw.formerIds
      : (raw.formerIds && typeof raw.formerIds === "object") ? Object.values(raw.formerIds) : [])
      .map(String).filter(Boolean),
    subtype: raw.subtype || "",
    trigger: raw.trigger || "",
    donEffect: raw.donEffect || "",
    artist: raw.artist || "",
    creator: raw.creator || "",
    setName: raw.setName || "",
    printType: raw.printType || "",
    addedAt: raw.addedAt || raw.importedAt || "",
    lastEditedAt: raw.lastEditedAt || "",
    // Exact shared-library key this card loaded from (set by loadSharedCards).
    // Kept so edit/delete can target the real entry even if it lives under a
    // legacy number-only key. Client-only: stripped before any Firebase write.
    __storageKey: raw.__storageKey || "",
    // Types read off the card picture for a card that has none (shared-library
    // index field, see saveTypeGuesses). Search only - never shown as its types.
    typeGuess: raw.type ? "" : (raw.typeGuess || ""),
    // Set when the card's base64 art was left in the cache (not loaded into
    // memory) - the tile lazy-loads it from IndexedDB by __storageKey.
    __cachedImg: Boolean(raw.__cachedImg),
    // How many alt arts the cached card has (the light pool drops the alt images
    // themselves) - so the grid can still show the alt-art cycle button.
    __altCount: Number(raw.__altCount) || 0
  };
}

function normalizeImportedCard(raw) {
  const category = normalizeCategory(raw.category || raw.cardType || raw.type);
  return normalizeCard(raw, category);
}

function normalizeCategory(value) {
  const text = String(value || "").trim().toLowerCase();
  if (["leader", "character", "event", "stage", "token"].includes(text)) return text;
  if (text.includes("leader")) return "leader";
  if (text.includes("event")) return "event";
  if (text.includes("stage")) return "stage";
  if (text.includes("token")) return "token";
  return "character";
}

function normalizeImagePath(path) {
  return String(path || "").replace(/^\.\.\//, "");
}

async function loadCardFile(file) {
  const cacheBreaker = file.optional ? `?v=${Date.now()}` : "";
  const response = await fetch(`${file.path}${cacheBreaker}`, { cache: file.optional ? "no-store" : "default" });

  if (!response.ok) {
    if (file.optional) return [];
    throw new Error(`Could not load ${file.path}`);
  }

  const payload = await response.json();
  const cards = Array.isArray(payload)
    ? payload
    : Object.values(payload || {});

  return cards.map(card => normalizeCard(card, file.category || card.category || card.cardType));
}

// Identity of a card in the pool. Keyed by CARD NUMBER for every category.
//
// Leaders used to be keyed by name instead, which silently collapsed different
// leaders that share a name - and in a custom set that's normal (there are five
// separate cards called "Ichigo Kurosaki" here). Only one of them would ever
// appear, with no error, so a newly added leader looked like it hadn't saved.
// Name is still the fallback for a card with no number at all.
function cardLibraryKey(card) {
  const category = normalizeCategory(card.category || card.cardType);
  const name = String(card.name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const number = String(card.cardNumber || card.id || "").trim().toLowerCase();
  // A card is unique by number AND collection: the same set number in two
  // different collections is two different cards and both must show in the pool.
  // Same number + same collection collapses to one (the newer copy wins).
  const collection = String(card.collection || "").trim().toLowerCase();

  return `${category}:${number || name}:${collection}`;
}

function dedupeCards(cards) {
  const seen = new Set();
  const deduped = [];

  cards.forEach(card => {
    const key = cardLibraryKey(card);
    if (seen.has(key)) return;
    seen.add(key);
    deduped.push(card);
  });

  return deduped;
}

// Pull the shared Firebase library into the shape the card pool expects.
// Failures are non-fatal: the site still runs on the bundled files.
async function loadSharedCardsForPool(options = {}) {
  const library = await getCardLibrary();
  // `ok` distinguishes a real read from a failure/absence, so callers can tell
  // "the library is genuinely empty" from "the read failed" and avoid wiping the
  // cards they already have on a transient error.
  if (!library) return { cards: [], deleted: new Set(), ok: false };

  // getPriority tells the library which collection to download first; onProgress
  // streams partial batches in so the grid fills as cards arrive. Both optional.
  const { getPriority, onProgress } = options;

  try {
    const { cards, deleted } = await library.loadSharedCards({
      getPriority,
      // Light mode: the pool keeps card METADATA only, never the base64 artwork
      // (the full library is hundreds of MB - loading it all crashed phones). Each
      // tile lazy-loads its own image from the cache when it scrolls into view.
      light: true,
      onProgress: onProgress
        ? partial => onProgress({
            cards: (partial.cards || []).map(card => normalizeCard(card, card.category || card.cardType)),
            deleted: partial.deleted || new Set()
          })
        : undefined
    });
    return {
      cards: cards.map(card => normalizeCard(card, card.category || card.cardType)),
      deleted: deleted || new Set(),
      ok: true
    };
  } catch (error) {
    console.warn("Shared cards not loaded into the pool:", error);
    return { cards: [], deleted: new Set(), ok: false };
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Official One Piece TCG card list
//
// Pulled live from a free, no-key public API (optcgapi.com), which is CORS-open
// (any site may fetch it) and whose card IMAGES are freely hotlinkable. Cached
// locally for a day so we don't hammer their VPS. Nothing is written to Firebase
// - zero shared storage. The cards live in a read-only "official-op" collection.
//
// Loaded LAZILY: only when you actually open the "Official One Piece TCG"
// collection (see openCollection), so the ~2500-card list never slows down the
// rest of the builder.
// ─────────────────────────────────────────────────────────────────────────
const OFFICIAL_COLLECTION = "official-op";
const OFFICIAL_CARDS_KEY = "official-optcg-cards-v1";
const OFFICIAL_CARDS_TTL_MS = 24 * 60 * 60 * 1000;
const OPTCG_API_BASE = "https://optcgapi.com/api";

// One optcgapi record -> our raw card shape (normalizeCard finishes the job).
function officialCardToRaw(c) {
  const category = normalizeCategory(c.card_type);
  const colors = String(c.card_color || "").trim().split(/[\s,/]+/).filter(Boolean).join(",").toLowerCase();
  return {
    id: c.card_set_id,
    cardNumber: c.card_set_id,
    name: c.card_name || "",
    category,
    cardType: category,
    color: colors,
    cost: category === "leader" ? "" : (c.card_cost ?? ""),
    life: category === "leader" ? (c.life ?? "") : "",
    power: c.card_power ?? "",
    counter: c.counter_amount ?? "",
    attribute: c.attribute || "",
    type: c.sub_types || "",
    subtype: c.sub_types || "",
    rarity: c.rarity || "",
    effect: c.card_text || "",
    image: c.card_image || "",
    collection: OFFICIAL_COLLECTION,
    setName: c.set_name || c.set_id || "",
    official: true,
    // Not a user upload: keeps Edit/Delete off these cards, and keeps them out
    // of the local-project / shared-library save paths.
    imported: false
  };
}

// Fetch every set's cards (plus starter-deck and promo cards) and flatten them.
async function fetchOfficialCardsFromApi() {
  const setsRes = await fetch(`${OPTCG_API_BASE}/allSets/`);
  if (!setsRes.ok) throw new Error(`sets HTTP ${setsRes.status}`);
  const sets = await setsRes.json();
  const setIds = (Array.isArray(sets) ? sets : []).map(s => s.set_id).filter(Boolean);

  const grab = url => fetch(url).then(r => (r.ok ? r.json() : [])).catch(() => []);
  const setCardGroups = await Promise.all(setIds.map(id => grab(`${OPTCG_API_BASE}/sets/${id}/`)));
  const extras = await Promise.all([
    grab(`${OPTCG_API_BASE}/allSTCards/`),
    grab(`${OPTCG_API_BASE}/allPromoCards/`)
  ]);

  const seen = new Set();
  const raws = [];
  [...setCardGroups.flat(), ...extras.flat()].forEach(c => {
    if (!c || !c.card_set_id) return;
    // DON!! cards aren't playable main-deck cards; they belong to the DON screen.
    if (String(c.card_type || "").toUpperCase().includes("DON")) return;
    if (seen.has(c.card_set_id)) return;
    seen.add(c.card_set_id);
    raws.push(officialCardToRaw(c));
  });
  return raws;
}

function readOfficialCardCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(OFFICIAL_CARDS_KEY) || "null");
    if (cached && Array.isArray(cached.cards)) return cached;
  } catch {}
  return null;
}

// Normalized official cards, from cache when fresh, else refetched. Never throws
// - a failed fetch falls back to any (even stale) cache, then to an empty list.
async function loadOfficialCards() {
  const cached = readOfficialCardCache();
  if (cached && (Date.now() - Number(cached.fetchedAt || 0)) < OFFICIAL_CARDS_TTL_MS) {
    return cached.cards.map(raw => normalizeCard(raw));
  }
  try {
    const raws = await fetchOfficialCardsFromApi();
    if (raws.length) {
      // Cache the normalized raws for reuse + the game. Best-effort: if it's too
      // big for localStorage we just refetch next time rather than failing.
      try { localStorage.setItem(OFFICIAL_CARDS_KEY, JSON.stringify({ fetchedAt: Date.now(), cards: raws })); } catch {}
      return raws.map(raw => normalizeCard(raw));
    }
  } catch (error) {
    console.warn("Official card list fetch failed, using cache if any:", error);
  }
  return cached ? cached.cards.map(raw => normalizeCard(raw)) : [];
}

// Lazily load the official list and fold it into the in-memory pool the first
// time it's needed (when the official collection is opened). Won't disturb the
// user's own cards - they win on any key collision.
let officialCardsLoaded = false;
let officialMergeInFlight = false;
async function ensureOfficialCardsLoaded() {
  if (officialCardsLoaded || officialMergeInFlight) return;
  officialMergeInFlight = true;
  state.officialLoading = true;
  renderCardGrid();
  try {
    const official = await loadOfficialCards();
    officialCardsLoaded = official.length > 0;
    const existing = new Set(state.cards.map(cardLibraryKey));
    const additions = official.filter(card => !existing.has(cardLibraryKey(card)));
    if (additions.length) {
      state.cards = dedupeCards([...state.cards, ...additions])
        .sort((a, b) => a.cardNumber.localeCompare(b.cardNumber));
      populateFilterOptions();
    }
  } catch (error) {
    console.warn("Official cards load failed:", error);
  } finally {
    officialMergeInFlight = false;
    state.officialLoading = false;
    renderAll();
  }
}

// Build the in-memory pool from the bundled cards, the shared library, this
// device's imported/local cards, and the shared tombstones. Pulled out of
// loadCardPool so the builder can paint the bundled cards immediately and then
// re-run once the shared library finishes downloading.
function assembleCardPool(loadedCards, sharedCards, deleted) {
  const byKey = new Map();
  loadedCards.forEach(card => {
    // NOTE: the tombstone set is keyed by the shared STORAGE key. app.js's
    // cardLibraryKey() returns a category-prefixed dedupe key
    // ("token:jjba-001:coll"), which never matches - use isCardTombstoned().
    // A deleted card must not come back from the bundled JSON file; that's
    // what made deleting a bundled card look like it silently failed.
    if (!isCardTombstoned(deleted, card)) byKey.set(cardLibraryKey(card), card);
  });
  // Shared copies win: they're the edited/newer version of a bundled card.
  sharedCards.forEach(card => byKey.set(cardLibraryKey(card), card));
  const pooledCards = [...byKey.values()];

  const loadedKeys = new Set(pooledCards.map(cardLibraryKey));
  const legacyCards = loadImportedCards()
    .map(normalizeImportedCard)
    .filter(card => !loadedKeys.has(cardLibraryKey(card)));

  // Cards saved to THIS device only (the fallback when the shared library
  // couldn't be written - e.g. auth not ready yet, rules not published, or a
  // network blip). Without merging these, a card would save, show for a moment,
  // then vanish on the next pool reload. Shared/bundled copies still win.
  legacyCards.forEach(card => loadedKeys.add(cardLibraryKey(card)));
  const localProjectCards = readLocalProjectCards()
    .map(normalizeImportedCard)
    .filter(card => !loadedKeys.has(cardLibraryKey(card))
      && !isCardTombstoned(deleted, card));

  return dedupeCards([
    // The all-access omni leader is always present, from code (never Firebase).
    getOmniLeaderCard(),
    ...pooledCards,
    ...legacyCards,
    ...localProjectCards
  ]).sort((a, b) => a.cardNumber.localeCompare(b.cardNumber));
}

// The last shared-library snapshot we successfully loaded. Kept so a reload can
// paint immediately WITHOUT dropping the shared cards it already had, and so a
// transient shared-load failure (a Firebase blip returning nothing) doesn't wipe
// every uploaded card - including DON!! cards, which live ONLY in the shared
// library and so would otherwise "appear then vanish" on the next reload.
let lastSharedPool = { cards: [], deleted: new Set() };
// Guards against overlapping loads: only the most recent call may write state.
let poolLoadToken = 0;

async function loadCardPool() {
  const token = ++poolLoadToken;
  try {
    const groups = await Promise.all(CARD_FILES.map(loadCardFile));
    const loadedCards = groups.flat();

    // Paint the collection picker RIGHT AWAY, but seed it with the LAST KNOWN
    // shared cards (not an empty set) so a reload never flashes the pool down to
    // just the bundled cards - that flash is what made a freshly-uploaded DON!!
    // card seem to disappear for a moment. First load has an empty snapshot, so
    // this is just the bundled cards then.
    if (token === poolLoadToken) {
      state.cards = assembleCardPool(loadedCards, lastSharedPool.cards, lastSharedPool.deleted);
      state.cardsLoading = false;
      state.sharedSyncing = true;
      populateFilterOptions();
      renderAll();
      updateImportStatus();
    }

    // Cards uploaded by players live ONLY in the shared library - they are not
    // written back into the bundled JSON files. Fetch them (downloads now run in
    // parallel) and merge them in without blocking that first paint.
    //
    // Two things make an opened collection usable while the rest still syncs:
    //   - getPriority() (re-read before each batch) downloads the collection the
    //     user is currently viewing FIRST. The all-access / official views want
    //     everything (or load separately), so they don't set a priority.
    //   - onProgress streams each batch straight into the pool and repaints the
    //     grid, so the collection fills in card-by-card instead of all-at-once.
    const streamPriority = () => {
      const active = state.activeCollection;
      if (!active || active === ALL_ACCESS_COLLECTION || active === OFFICIAL_COLLECTION) return null;
      return active;
    };
    // How many cards are visible in the view the user is looking at right now, so
    // we only repaint when THAT number grows. Without this the grid would rebuild
    // (and jump back to the top) on every batch - including the background ones
    // that add nothing to the open collection - while the user is scrolling it.
    const visibleCardCount = () => {
      const active = state.activeCollection;
      if (!active || active === ALL_ACCESS_COLLECTION) return state.cards.length;
      return state.cards.filter(c => (c.collection || COLLECTION_DEFAULT) === active).length;
    };
    let lastStreamCount = -1;
    // The most recent batch painted by onProgress. The FIRST batch now comes
    // straight from the on-device cache (offline-first), before any network - so
    // if the server reconcile later fails, we fall back to THIS instead of
    // wiping the pool down to the bundled cards (which would flash the cached
    // library away on a flaky/offline connection).
    let lastPainted = null;
    const fresh = await loadSharedCardsForPool({
      getPriority: streamPriority,
      onProgress: partial => {
        // A newer reload has superseded this one - don't paint stale batches.
        if (token !== poolLoadToken) return;
        lastPainted = partial;
        state.cards = assembleCardPool(loadedCards, partial.cards, partial.deleted);
        const count = visibleCardCount();
        if (count === lastStreamCount) return;   // nothing new on this screen
        lastStreamCount = count;
        renderCardGrid();
      }
    });

    // If the read FAILED (offline, rules hiccup, dropped index read), keep what
    // we already have instead of wiping every shared/DON!! card: prefer the
    // cache-painted batch from this load, then the last good snapshot. A
    // successful read always wins - even an empty one, so real deletions still
    // take effect.
    const fallbackShared = (lastPainted && lastPainted.cards && lastPainted.cards.length)
      ? { cards: lastPainted.cards, deleted: lastPainted.deleted || new Set(), ok: true }
      : lastSharedPool;
    const useShared = fresh.ok ? fresh : fallbackShared;
    lastSharedPool = useShared;

    // Only the most recent load writes state, so overlapping reloads can't clobber
    // a newer result with a staler one.
    if (token === poolLoadToken) {
      state.cards = assembleCardPool(loadedCards, useShared.cards, useShared.deleted);
      state.sharedSyncing = false;
      // Only after a real, complete read of the library.
      if (fresh.ok) repairAllDeckCardIds();
      populateFilterOptions();
      renderAll();
      updateImportStatus();
    }

    // NOTE: the big official-card list is NOT loaded here - it would slow down
    // the whole builder. It's loaded lazily the first time you open the
    // "Official One Piece TCG" collection (see openCollection).
  } catch (error) {
    if (token !== poolLoadToken) return;
    state.cardsLoading = false;
    state.sharedSyncing = false;
    el.cardGrid.style.display = "";
    el.cardGrid.innerHTML = `<div class="empty">Card data could not be loaded. Run this through the included local server, then refresh.</div>`;
    if (el.phaseLog) el.phaseLog.textContent = error.message;
    setGameLog(error.message);
  }
}

function loadImportedCards() {
  try {
    const cards = JSON.parse(localStorage.getItem(CUSTOM_CARDS_KEY) || "[]");
    if (!Array.isArray(cards)) return [];
    return dedupeImportedCards(cards);
  } catch {
    localStorage.removeItem(CUSTOM_CARDS_KEY);
    return [];
  }
}

function importedCardDedupeKey(card) {
  const category = normalizeCategory(card.category || card.cardType || card.type);
  const name = String(card.name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  return category === "leader" && name
    ? `${category}:${name}`
    : `${category}:${card.cardNumber || card.id || name}`;
}

function dedupeImportedCards(cards) {
  const seen = new Set();
  const deduped = [];

  cards.forEach(card => {
    const key = importedCardDedupeKey(card);

    if (seen.has(key)) return;
    seen.add(key);
    deduped.push(card);
  });

  if (deduped.length !== cards.length) {
    try {
      localStorage.setItem(CUSTOM_CARDS_KEY, JSON.stringify(deduped));
    } catch (error) {
      console.warn(error);
    }
  }

  return deduped;
}

function saveImportedCards(cards) {
  try {
    localStorage.setItem(CUSTOM_CARDS_KEY, JSON.stringify(cards));
    syncPush(CUSTOM_CARDS_KEY);
    return true;
  } catch (error) {
    console.error(error);
    toast("Card library storage is full. Clear imports or use a smaller image.");
    return false;
  }
}

// ── Card storage: server vs static hosting ───────────────
// Saving cards normally POSTs to /api/project-cards, which only exists when the
// bundled Node server is running. On static hosting (GitHub Pages) there is no
// backend, so that POST 404s and saving used to fail outright with "start the
// local server". Instead we fall back to this browser's own storage: the shipped
// JSON file stays the shared baseline, and anything saved here is layered on top
// of it for this device.
const LOCAL_PROJECT_CARDS_KEY = "custom-cards-sim-local-project-cards-v1";
const LOCAL_PROJECT_DELETIONS_KEY = "custom-cards-sim-local-project-deletions-v1";

// Cached so we don't fire a doomed request on every single save.
let projectCardsApiAvailable = null;

// The shared Firebase-backed card library. Loaded lazily (and only once) because
// app.js is a classic script and the service is an ES module.
let cardLibraryPromise = null;
let cardLibraryUnavailable = false;
// Guards the one-time auto-publish of the bundled cards on a fresh deployment.
let sharedLibrarySeedAttempted = false;
// So the "library unreachable" warning appears once, not on every save.
let sharedLibraryWarned = false;

function getCardLibrary() {
  if (cardLibraryUnavailable) return Promise.resolve(null);
  if (!cardLibraryPromise) {
    cardLibraryPromise = import("./js/firebase/cardLibraryService.js?v=collections-19")
      .catch(error => {
        console.warn("Shared card library unavailable:", error);
        cardLibraryUnavailable = true;
        return null;
      });
  }
  return cardLibraryPromise;
}

// ── Per-account cloud sync (decks / settings / local cards) ─────────────────
// Saved decks etc. live in this device's localStorage; signing into an account
// should carry them to your other devices. On sign-in we PULL the account's data,
// MERGE it with what's local (lossless: union by name/key, newer wins - never
// deletes a one-device deck), write the result back, and PUSH the merge up so all
// devices converge. Afterwards each save pushes just that key. See userDataSync.js.
let userSyncPromise = null;
function getUserSync() {
  if (!userSyncPromise) {
    userSyncPromise = import("./js/firebase/userDataSync.js?v=sync-2")
      .catch(error => { console.warn("Account sync unavailable:", error); return null; });
  }
  return userSyncPromise;
}

// Which localStorage keys follow the account, and how to reconcile each.
//   decks  - array of { name, savedAt, ... }: union by name, newer savedAt wins.
//   cards  - array of cards: union by number+collection (or id), newer edit wins.
//   lww    - any value: last write wins, by a per-key timestamp.
// NOTE: string literals (not the *_KEY consts) on purpose - this array is
// evaluated at module load, before some of those `const`s are initialized, so
// referencing them here would throw a temporal-dead-zone ReferenceError and
// break the whole script. They must stay byte-identical to the consts.
const SYNC_SPECS = [
  { key: "custom-cards-sim-luffy-only-saved-decks-v1", mode: "decks" },  // SAVED_DECKS_KEY
  { key: "custom-don-decks-v1",                        mode: "decks" },  // DON_DECKS_KEY
  { key: "custom-cards-sim-luffy-only-v1",             mode: "lww"   },  // STORAGE_KEY (working draft)
  { key: "custom-cards-allow-any-deck-size-v1",        mode: "lww"   },  // ALLOW_ANY_DECK_SIZE_KEY
  { key: "gameSettings",                               mode: "lww"   },
  { key: "manualPlaySettings",                         mode: "lww"   },
  { key: "cc_hotkeys_v1",                              mode: "lww"   },  // HOTKEYS_KEY
  { key: "custom-cards-alt-art-prefs-v1",              mode: "lww"   },  // ALT_ART_PREFS_KEY
  { key: "custom-cards-sim-imported-cards-v1",         mode: "cards" },  // CUSTOM_CARDS_KEY
  { key: "custom-cards-sim-local-project-cards-v1",    mode: "cards" },  // LOCAL_PROJECT_CARDS_KEY
];
const SYNC_META_KEY = "cc_sync_meta_v1";  // { key: lastPushedAtMs }
let syncCurrentUid = null;
const syncPushTimers = {};

function readSyncMeta() {
  try { return JSON.parse(localStorage.getItem(SYNC_META_KEY) || "{}") || {}; }
  catch { return {}; }
}
function writeSyncMeta(meta) {
  try { localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta)); } catch (e) {}
}

function parseArr(json) {
  try { const v = JSON.parse(json); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
function deckTime(d) { return Date.parse(d && d.savedAt) || 0; }
function cardKeyOf(c) {
  const num = String(c?.cardNumber || c?.id || "").toLowerCase();
  const col = String(c?.collection || "").toLowerCase();
  return num ? `${num}__${col}` : "";
}
function cardTime(c) { return Date.parse(c?.lastEditedAt || c?.addedAt || c?.importedAt) || 0; }

// Union two arrays keyed by `keyFn`, keeping the entry with the larger `timeFn`.
function unionBy(localArr, cloudArr, keyFn, timeFn) {
  const byKey = new Map();
  const take = (arr) => arr.forEach(item => {
    const k = keyFn(item);
    if (!k) return;
    const prev = byKey.get(k);
    if (!prev || timeFn(item) >= timeFn(prev)) byKey.set(k, item);
  });
  take(localArr);            // seed with local
  take(cloudArr);            // cloud overrides only when newer (>=)
  return [...byKey.values()];
}

// Reconcile one key against its cloud blob. Returns { localValue, pushValue } —
// either may be null when nothing needs writing on that side.
function reconcileSyncKey(spec, cloudEntry, meta, now) {
  const localRaw = (() => { try { return localStorage.getItem(spec.key); } catch { return null; } })();
  const cloudJson = cloudEntry && typeof cloudEntry.json === "string" ? cloudEntry.json : null;

  if (spec.mode === "decks" || spec.mode === "cards") {
    if (cloudJson == null) {
      // Nothing in the cloud yet: upload local if we have any.
      return { localValue: null, pushValue: localRaw != null ? localRaw : null };
    }
    const isCards = spec.mode === "cards";
    const merged = unionBy(
      parseArr(localRaw), parseArr(cloudJson),
      isCards ? cardKeyOf : (d => String(d?.name || "").toLowerCase()),
      isCards ? cardTime : deckTime
    );
    const mergedJson = JSON.stringify(merged);
    return {
      localValue: mergedJson !== localRaw ? mergedJson : null,
      pushValue: mergedJson !== cloudJson ? mergedJson : null
    };
  }

  // lww: newer timestamp wins.
  const localAt = Number(meta[spec.key] || 0);
  const cloudAt = Number(cloudEntry && cloudEntry.at || 0);
  if (cloudJson != null && cloudAt > localAt) {
    return { localValue: cloudJson, pushValue: null, adoptedAt: cloudAt };
  }
  if (localRaw != null && (cloudJson == null || localAt >= cloudAt)) {
    return { localValue: null, pushValue: localRaw };
  }
  return { localValue: null, pushValue: null };
}

async function syncPullMergePush(uid) {
  if (!uid) return;
  syncCurrentUid = uid;
  const mod = await getUserSync();
  if (!mod) return;

  const cloud = await mod.pullUserData(uid);
  const meta = readSyncMeta();
  const now = Date.now();
  const toPush = {};
  let localChanged = false;

  SYNC_SPECS.forEach(spec => {
    const sk = mod.sanitizeSyncKey(spec.key);
    const res = reconcileSyncKey(spec, cloud[sk], meta, now);
    if (res.localValue != null) {
      try { localStorage.setItem(spec.key, res.localValue); } catch (e) {}
      localChanged = true;
    }
    if (res.adoptedAt) meta[spec.key] = res.adoptedAt;
    if (res.pushValue != null) {
      const at = Math.max(now, Number(meta[spec.key] || 0) + 1);
      meta[spec.key] = at;
      toPush[sk] = { at, json: res.pushValue };
    }
  });

  writeSyncMeta(meta);
  if (Object.keys(toPush).length) mod.pushUserData(uid, toPush);

  if (localChanged) {
    // New decks/cards/settings arrived - reflect them without a reload.
    loadSavedDeck();       // re-read the working draft (leader/deck/tokens/starting)
    loadCardPool();        // re-read local cards into the pool
    renderSavedDecks?.();
    renderAll?.();
    toast?.("Synced your account decks & settings");
  }
}

// Push one key's current value to the account after a save. The actual controller
// now lives in userDataSync.js, driven by auth-ui.js so it runs on EVERY page
// (home, game board, lobby). This just forwards to it via the global it exposes.
// (The reconcile/merge helpers above are retained but no longer wired here.)
function syncPush(key) {
  try { window.ccSyncPush && window.ccSyncPush(key); } catch (e) {}
}

// When the shared sync applies new account data, refresh the builder so pulled
// decks/cards/settings show without a reload.
document.addEventListener("cc-sync-applied", () => {
  try {
    loadSavedDeck();          // re-read the working draft
    loadCardPool();           // re-read local cards into the pool
    renderSavedDecks && renderSavedDecks();
    renderAll && renderAll();
    // Refresh the Settings previews for pulled custom board images.
    if (typeof CUSTOM_IMAGE_KEYS === "object") {
      Object.keys(CUSTOM_IMAGE_KEYS).forEach(k => { try { refreshCustomImagePreview(k); } catch (e) {} });
    }
  } catch (e) {}
});

// The shared-library STORAGE key. MUST stay byte-for-byte identical to
// cardLibraryService.cardLibraryKey(), because tombstones (the `deleted` set)
// are keyed this way and are matched against it. Number + collection, sanitized
// to a legal Firebase path segment, with the plain number kept when there's no
// collection (legacy / bundled cards).
function projectCardKey(card) {
  const number = String(card?.cardNumber || card?.id || "").trim().replace(/[.#$/\[\]]/g, "-");
  if (!number) return "";
  const collection = String(card?.collection || "").trim().replace(/[.#$/\[\]]/g, "-");
  return collection ? `${number}__${collection}` : number;
}

// The pre-collection storage key for the same card. Tombstones written before
// collections were part of the key live at the bare number, so a card must be
// checked against BOTH to stay deleted after this migration.
function legacyProjectKey(card) {
  return String(card?.cardNumber || card?.id || "").trim().replace(/[.#$/\[\]]/g, "-");
}

function isCardTombstoned(deleted, card) {
  return deleted.has(projectCardKey(card)) || deleted.has(legacyProjectKey(card));
}

function readLocalProjectCards() {
  try {
    const cards = JSON.parse(localStorage.getItem(LOCAL_PROJECT_CARDS_KEY) || "[]");
    return Array.isArray(cards) ? cards : [];
  } catch {
    // Never auto-delete on a parse hiccup - that would silently wipe the user's
    // device-only cards. Just treat it as empty for this read.
    return [];
  }
}

function readLocalProjectDeletions() {
  try {
    const keys = JSON.parse(localStorage.getItem(LOCAL_PROJECT_DELETIONS_KEY) || "[]");
    return new Set(Array.isArray(keys) ? keys : []);
  } catch {
    localStorage.removeItem(LOCAL_PROJECT_DELETIONS_KEY);
    return new Set();
  }
}

// Read just the shipped file, with no local layer applied.
async function loadShippedProjectCards() {
  try {
    const response = await fetch(`data/cards/custom-project-cards.json?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return [];
    const payload = await response.json();
    return Array.isArray(payload) ? payload : Object.values(payload || {});
  } catch {
    return [];
  }
}

async function loadProjectCards() {
  const shipped = await loadShippedProjectCards();
  const merged = new Map();

  // Deletions come from two places: this browser's local layer (used when the
  // shared library is unreachable) and the shared tombstones. Both must be
  // honoured here - checking only the local set meant a deleted bundled card
  // stayed in this list, and the next save re-uploaded it and wiped its
  // tombstone. That's why deleted cards kept coming back.
  const deleted = readLocalProjectDeletions();

  const library = await getCardLibrary();
  let sharedCards = [];
  if (library) {
    try {
      const shared = await library.loadSharedCards();
      sharedCards = shared.cards;
      (shared.deleted || new Set()).forEach(key => deleted.add(key));
    } catch (error) {
      console.warn("Could not load shared cards:", error);
    }
  }

  // 1. Cards that ship with the repo are the baseline.
  shipped.forEach(card => {
    const key = projectCardKey(card);
    if (key && !isCardTombstoned(deleted, card)) merged.set(key, card);
  });

  // 2. The shared Firebase library layers on top - this is what makes a card
  //    uploaded by one player visible to everyone, permanently.
  if (library) {
    try {
      let cards = sharedCards;

      // Publish any bundled card the library doesn't have yet. Runs on every
      // page load rather than only when the library is empty, so a fresh
      // deployment - or a repo update that adds new cards - lands in the shared
      // library with no button to press. Seeding skips cards that already exist
      // and cards someone deliberately deleted, so it's safe to repeat and safe
      // if several visitors load at once. The flag keeps it to one attempt per
      // page load.
      if (shipped.length && !sharedLibrarySeedAttempted) {
        sharedLibrarySeedAttempted = true;
        const seeded = await library.seedSharedCardsFrom(shipped);
        if (seeded) {
          console.info(`Published ${seeded} bundled card(s) to the shared library.`);
          ({ cards } = await library.loadSharedCards());
        }
      }

      cards.forEach(card => {
        const key = projectCardKey(card);
        if (key) merged.set(key, card);
      });
    } catch (error) {
      // Offline or misconfigured Firebase must not stop the app loading; the
      // shipped set plus anything cached locally still works.
      console.warn("Could not load shared cards:", error);
    }
  }

  // 3. Anything saved to this browser (used when Firebase is unreachable).
  readLocalProjectCards().forEach(card => {
    const key = projectCardKey(card);
    if (key) merged.set(key, card);
  });

  return [...merged.values()];
}

// Persist the full card set to this browser. Deletions are recorded separately:
// without them, removing a card that ships in the JSON file would just reappear
// on the next load.
async function saveProjectCardsLocally(cards) {
  const shipped = await loadShippedProjectCards();
  const keptKeys = new Set(cards.map(projectCardKey).filter(Boolean));
  const deletions = shipped
    .map(projectCardKey)
    .filter(key => key && !keptKeys.has(key));

  try {
    localStorage.setItem(LOCAL_PROJECT_CARDS_KEY, JSON.stringify(cards));
    localStorage.setItem(LOCAL_PROJECT_DELETIONS_KEY, JSON.stringify(deletions));
    syncPush(LOCAL_PROJECT_CARDS_KEY);
    return true;
  } catch (error) {
    console.error(error);
    toast("Browser storage is full. Delete some cards or use smaller images.");
    return false;
  }
}

function projectCardsToObject(cards) {
  return cards.reduce((result, card) => {
    // Key by number+collection so the same set number in two collections keeps
    // both on-device (mirrors the shared library). cardNumber below stays the
    // human number, never this compound key.
    const key = projectCardKey(card);
    if (!key) return result;
    const number = String(card.cardNumber || card.id || "").trim();
    const effects = dedupeEffects(card.effects || []);
    const effectKeys = new Set(effects.map(effectDedupeKey));
    const customEffectV2 = dedupeCustomEffectV2([], card.customEffectV2)
      .filter(effect => !effectKeys.has(effectDedupeKey(effect)));
    const effectBlocks = dedupeEffects(card.effectBlocks || []);
    result[key] = {
      ...card,
      id: card.id || number || key,
      cardNumber: number || key,
      effects,
      customEffectV2,
      effectBlocks,
      imported: card.imported !== false
    };
    return result;
  }, {});
}

// Publish ONE card. Saving used to hand the whole library to syncSharedCards,
// which diffed ~40 cards of base64 artwork on every save - slow enough that a
// card seemed not to appear until later, and it re-uploaded deleted cards that
// were still in the list (clearing their tombstones). Writing just the card
// being saved is instant and can't disturb anything else.
// The database refused a write (its rules, not the network).
function isPermissionDenied(error) {
  return /permission[_ ]denied/i.test(String((error && (error.code || error.message)) || error || ""));
}

async function publishSingleCard(card) {
  if (!canAddToCollection(card.collection)) {
    const name = getCollectionRecord(card.collection)?.name;
    toast(name
      ? `You can't add cards to "${name}" - only its owner and editors can. Pick one of your own collections.`
      : "Choose a collection for this card first.");
    return false;
  }
  const library = await getCardLibrary();

  if (library) {
    try {
      await library.saveSharedCard(card);
      localStorage.removeItem(LOCAL_PROJECT_CARDS_KEY);
      localStorage.removeItem(LOCAL_PROJECT_DELETIONS_KEY);
      return "shared";
    } catch (error) {
      // The database said no (not your card / not your collection). Saving a
      // private copy on this device instead would only look like it worked.
      if (isPermissionDenied(error)) {
        toast("You don't have permission to change this card. Ask the collection's owner to add you as an editor.");
        return false;
      }
      console.warn("Shared card save failed, falling back:", error);
      if (!sharedLibraryWarned) {
        sharedLibraryWarned = true;
        toast("Saved to this browser only — shared library unreachable (see Settings)");
      }
    }
  }

  // No library (offline / static-only): keep the whole-list local fallback.
  // Returns "local" so bulk callers can tell shared saves from device-only ones.
  const existing = (await loadProjectCards())
    .filter(other => projectCardKey(other) !== projectCardKey(card));
  return saveProjectCardsLocally([...existing, card]) ? "local" : false;
}

async function saveProjectCards(cards) {
  // Shared Firebase library first: this is the only store that persists for
  // EVERY player, and it works on static hosting where there's no backend.
  const library = await getCardLibrary();
  if (library) {
    try {
      const { uploaded, deleted } = await library.syncSharedCards(cards);
      if (uploaded || deleted) {
        toast(uploaded
          ? `Saved to the shared library — everyone can use ${uploaded === 1 ? "it" : "them"} now`
          : "Removed from the shared library");
      }
      // Clear any browser-only copies now that the real library has them.
      localStorage.removeItem(LOCAL_PROJECT_CARDS_KEY);
      localStorage.removeItem(LOCAL_PROJECT_DELETIONS_KEY);
      return true;
    } catch (error) {
      console.warn("Shared card save failed, falling back:", error);
      // Warn once per session, not on every save - the caller already toasts
      // "<card> saved", and two toasts per save was just noise.
      if (!sharedLibraryWarned) {
        sharedLibraryWarned = true;
        toast("Saved to this browser only — shared library unreachable (see Settings)");
      }
      return saveProjectCardsLocally(cards);
    }
  }

  // Skip the request entirely once we know there's no backend (static hosting).
  if (projectCardsApiAvailable === false) {
    const saved = await saveProjectCardsLocally(cards);
    if (saved) toast("Card saved to this browser");
    return saved;
  }

  try {
    const response = await fetch(PROJECT_CARDS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(projectCardsToObject(cards))
    });

    // 404/405 means we're on static hosting with no API behind this path;
    // anything else is a genuine server-side failure worth surfacing.
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      projectCardsApiAvailable = false;
      const saved = await saveProjectCardsLocally(cards);
      if (saved) toast("Card saved to this browser");
      return saved;
    }

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || `Server returned ${response.status}`);
    }

    projectCardsApiAvailable = true;
    return true;
  } catch (error) {
    // A thrown fetch is a network-level failure - on GitHub Pages the request
    // never reaches anything, so treat it the same as a missing API.
    if (error instanceof TypeError) {
      projectCardsApiAvailable = false;
      const saved = await saveProjectCardsLocally(cards);
      if (saved) toast("Card saved to this browser");
      return saved;
    }

    console.error(error);
    toast(`Save failed: ${error.message}`);
    return false;
  }
}

function nextImportedCardNumber(prefix = "JJBA") {
  const numbers = [
    ...state.cards,
    ...loadImportedCards()
  ]
    .map(card => String(card.cardNumber || ""))
    .map(number => number.match(new RegExp(`^${prefix}-(\\d+)$`, "i"))?.[1])
    .filter(Boolean)
    .map(Number);
  const next = numbers.length ? Math.max(...numbers) + 1 : 1;
  return `${prefix}-${String(next).padStart(3, "0")}`;
}

function updateImportStatus() {
  if (!el.importStatus) return;
  const importedCount = state.cards.filter(card => card.imported || card.needsCoding).length;
  el.importStatus.textContent = `Custom/project cards: ${importedCount}`;
}

function openCardImportDialog() {
  if (!el.cardImportDialog) return;
  if (!el.importCardNumber.value.trim()) {
    el.importCardNumber.value = nextImportedCardNumber();
  }
  updateImportStatus();
  el.cardImportDialog.showModal();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Custom DON!! decks
//
// Works like the deck builder, but for DON!!. DON!! cards are shared library
// cards flagged `donCard: true` (in a hidden "don-cards" collection so they
// never show up in the normal card pool). A DON!! deck is a saved list of up to
// 10 of those cards, WITH each card's art embedded so the game never has to look
// them up. Players pick a deck at game start; no deck / no selection falls back
// to the standard 10 DON!!. Saved decks live per-device (localStorage) like the
// main saved decks; the DON!! cards themselves are shared for everyone.
// ─────────────────────────────────────────────────────────────────────────
const DON_DECKS_KEY = "custom-don-decks-v1";
const DON_ACTIVE_DECK_KEY = "custom-don-active-deck-v1";
const DON_COLLECTION = "don-cards";
const DON_DECK_MAX = 10;

// The deck currently being built in the DON!! screen: { editId, cards:[{n,art,name}] }.
let donBuild = { editId: "", cards: [] };

function getDonDecks() {
  try {
    const list = JSON.parse(localStorage.getItem(DON_DECKS_KEY) || "[]");
    return Array.isArray(list) ? list.filter(d => d && Array.isArray(d.cards)) : [];
  } catch { return []; }
}

function saveDonDecks(list) {
  try { localStorage.setItem(DON_DECKS_KEY, JSON.stringify(list || [])); } catch {}
  syncPush(DON_DECKS_KEY);
}

function getActiveDonDeckId() {
  try { return localStorage.getItem(DON_ACTIVE_DECK_KEY) || ""; } catch { return ""; }
}

function setActiveDonDeckId(id) {
  try {
    if (id) localStorage.setItem(DON_ACTIVE_DECK_KEY, id);
    else localStorage.removeItem(DON_ACTIVE_DECK_KEY);
  } catch {}
}

// Per-board DON!! deck choices on the Practice board, so each of the two decks
// can use a different DON!! deck. Keyed "player"/"opponent"; empty = fall back
// to the globally-active DON!! deck (which keeps old behaviour for anyone who
// hasn't picked per-board).
const PRACTICE_DON_KEY = "custom-practice-don-decks-v1";
function getPracticeDonDeckIds() {
  try {
    const o = JSON.parse(localStorage.getItem(PRACTICE_DON_KEY) || "{}") || {};
    return { player: o.player || "", opponent: o.opponent || "" };
  } catch { return { player: "", opponent: "" }; }
}
function setPracticeDonDeckId(key, id) {
  if (key !== "player" && key !== "opponent") return;
  const o = getPracticeDonDeckIds();
  o[key] = id || "";
  try { localStorage.setItem(PRACTICE_DON_KEY, JSON.stringify(o)); } catch {}
}

// ---- Hotkeys ----------------------------------------------------------
// User-defined keyboard shortcuts for the game board. Each hotkey:
//   { id, key, mods?: { ctrl, alt, shift }, trigger:"click"|"hold", action, noteText }
// `mods` is written by every key recorded since v289: then `key` is the key with
// letters lower-cased and Ctrl/Alt/Shift must match exactly (see self.js
// hotkeyMatches). Older hotkeys have no `mods` and keep their key as typed.
// In a match, the player clicks a card then presses the key to run the action
// on that card. Stored per-device in localStorage; self.js reads the same key.
const HOTKEYS_KEY = "cc_hotkeys_v1";
const HOTKEY_ACTIONS = [
  { value: "arrow", label: "Draw an arrow" },
  { value: "notes", label: "Open the notes menu" },
  { value: "write", label: "Write a note" },
  { value: "delete", label: "Delete note" },
  { value: "sorthand", label: "Sort hand (no card needed)" },
  { value: "declare", label: "Declare effect (announce in chat)" },
  // Stackable power counters: each press adjusts the selected leader/character's
  // manual power modifier by ±1000 (press +1000 twice for +2000, etc.).
  { value: "powerplus", label: "+1000 power (stacks)" },
  { value: "powerminus", label: "-1000 power (stacks)" },
  // Stackable cost counters, in increments of 1.
  { value: "costplus", label: "+1 cost (stacks)" },
  { value: "costminus", label: "-1 cost (stacks)" },
  { value: "endturn", label: "End turn (no card needed)" },
];

function getHotkeys() {
  try {
    const list = JSON.parse(localStorage.getItem(HOTKEYS_KEY) || "[]");
    return Array.isArray(list) ? list.filter(h => h && h.id) : [];
  } catch { return []; }
}

function saveHotkeys(list) {
  try { localStorage.setItem(HOTKEYS_KEY, JSON.stringify(list || [])); } catch {}
  syncPush(HOTKEYS_KEY);
}

const HOTKEY_KEY_NAMES = { " ": "Space", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
const HOTKEY_MODIFIER_KEYS = ["Control", "Alt", "Shift", "Meta", "AltGraph", "CapsLock", "OS"];

function hotkeyKeyName(key) {
  if (HOTKEY_KEY_NAMES[key]) return HOTKEY_KEY_NAMES[key];
  if (key.length === 1) return key.toUpperCase();
  return key;
}

// "Ctrl + Shift + S", "Alt + ↑", or just "P".
function hotkeyComboLabel(mods, key) {
  const parts = [];
  if (mods && mods.ctrl) parts.push("Ctrl");
  if (mods && mods.alt) parts.push("Alt");
  if (mods && mods.shift) parts.push("Shift");
  parts.push(key ? hotkeyKeyName(key) : "…");
  return parts.join(" + ");
}

function hotkeyKeyLabel(hk) {
  return hk && hk.key ? hotkeyComboLabel(hk.mods, hk.key) : "Not set";
}

function actionLabel(action) {
  return (HOTKEY_ACTIONS.find(a => a.value === action) || {}).label || "Draw an arrow";
}

// State: which hotkey is currently capturing a keypress (id or "").
let hotkeyCapturingId = "";

function renderHotkeys() {
  const list = document.getElementById("hotkeysList");
  if (!list) return;
  const hotkeys = getHotkeys();
  if (!hotkeys.length) {
    list.innerHTML = `<p class="hotkeys-empty">No hotkeys yet. Click "+ New Hotkey" to make one.</p>`;
    return;
  }
  list.innerHTML = hotkeys.map(hk => {
    const capturing = hotkeyCapturingId === hk.id;
    const keyBtnLabel = capturing ? "Press a key or combo…" : hotkeyKeyLabel(hk);
    const optionsHtml = HOTKEY_ACTIONS.map(a =>
      `<option value="${a.value}"${a.value === hk.action ? " selected" : ""}>${a.label}</option>`
    ).join("");
    const noteRow = hk.action === "write"
      ? `<label class="hotkey-note-field"><span>Note text</span>
           <input type="text" data-hotkey-note="${hk.id}" autocomplete="off" maxlength="120" value="${escapeAttr(hk.noteText || "")}" placeholder="Text to write on the card"></label>`
      : "";
    return `<div class="hotkey-card" data-hotkey-id="${hk.id}">
      <div class="hotkey-row">
        <div class="hotkey-field">
          <span class="hotkey-label">Key</span>
          <button type="button" class="hotkey-key-btn${capturing ? " capturing" : ""}" data-hotkey-capture="${hk.id}">${keyBtnLabel}</button>
        </div>
        <div class="hotkey-field">
          <span class="hotkey-label">Trigger</span>
          <div class="hotkey-trigger" data-hotkey-trigger-group="${hk.id}">
            <button type="button" class="hotkey-trigger-btn${hk.trigger !== "hold" ? " active" : ""}" data-hotkey-trigger="${hk.id}" data-trigger-val="click">Click</button>
            <button type="button" class="hotkey-trigger-btn${hk.trigger === "hold" ? " active" : ""}" data-hotkey-trigger="${hk.id}" data-trigger-val="hold">Hold</button>
          </div>
        </div>
        <div class="hotkey-field hotkey-field-grow">
          <span class="hotkey-label">Does</span>
          <select data-hotkey-action="${hk.id}">${optionsHtml}</select>
        </div>
        <button type="button" class="hotkey-delete-btn" data-hotkey-delete="${hk.id}" title="Delete hotkey">✕</button>
      </div>
      ${noteRow}
    </div>`;
  }).join("");
}

function escapeAttr(str) {
  return String(str).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function addHotkey() {
  const list = getHotkeys();
  list.push({ id: `hk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, key: "", trigger: "click", action: "arrow", noteText: "" });
  saveHotkeys(list);
  renderHotkeys();
}

// Wire the Hotkeys view once. Delegated so per-hotkey controls keep working.
function setupHotkeysView() {
  const view = document.getElementById("hotkeysView");
  if (!view || view.dataset.wired) return;
  view.dataset.wired = "1";

  document.getElementById("addHotkeyBtn")?.addEventListener("click", addHotkey);

  view.addEventListener("click", event => {
    const captureBtn = event.target.closest("[data-hotkey-capture]");
    if (captureBtn) {
      hotkeyCapturingId = hotkeyCapturingId === captureBtn.dataset.hotkeyCapture ? "" : captureBtn.dataset.hotkeyCapture;
      renderHotkeys();
      return;
    }
    const triggerBtn = event.target.closest("[data-hotkey-trigger]");
    if (triggerBtn) {
      const id = triggerBtn.dataset.hotkeyTrigger;
      const list = getHotkeys();
      const hk = list.find(h => h.id === id);
      if (hk) { hk.trigger = triggerBtn.dataset.triggerVal; saveHotkeys(list); renderHotkeys(); }
      return;
    }
    const deleteBtn = event.target.closest("[data-hotkey-delete]");
    if (deleteBtn) {
      saveHotkeys(getHotkeys().filter(h => h.id !== deleteBtn.dataset.hotkeyDelete));
      renderHotkeys();
      return;
    }
  });

  view.addEventListener("change", event => {
    const actionSel = event.target.closest("[data-hotkey-action]");
    if (actionSel) {
      const id = actionSel.dataset.hotkeyAction;
      const list = getHotkeys();
      const hk = list.find(h => h.id === id);
      if (hk) { hk.action = actionSel.value; saveHotkeys(list); renderHotkeys(); }
    }
  });

  view.addEventListener("input", event => {
    const noteInput = event.target.closest("[data-hotkey-note]");
    if (noteInput) {
      const id = noteInput.dataset.hotkeyNote;
      const list = getHotkeys();
      const hk = list.find(h => h.id === id);
      if (hk) { hk.noteText = noteInput.value; saveHotkeys(list); }
    }
  });

  // Capture the next keypress when a key button is armed. Ctrl / Alt / Shift on
  // their own only show in the button ("Ctrl + …"): the combo is saved when the
  // real key comes, together with whichever of them are held at that moment.
  document.addEventListener("keydown", event => {
    if (!hotkeyCapturingId) return;
    if (state.activeView !== "hotkeys") return;
    event.preventDefault();
    if (event.key === "Escape") { hotkeyCapturingId = ""; renderHotkeys(); return; }
    const mods = { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey };
    if (HOTKEY_MODIFIER_KEYS.includes(event.key)) {
      const btn = document.querySelector(`[data-hotkey-capture="${hotkeyCapturingId}"]`);
      if (btn) btn.textContent = hotkeyComboLabel(mods, "");
      return;
    }
    const list = getHotkeys();
    const hk = list.find(h => h.id === hotkeyCapturingId);
    if (hk) {
      hk.key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      hk.mods = mods;
      saveHotkeys(list);
    }
    hotkeyCapturingId = "";
    renderHotkeys();
  }, true);
}

// Every DON!! card currently in the shared pool.
function getDonPoolCards() {
  return (state.cards || []).filter(card => card && card.donCard);
}

// Open (or refresh) the whole DON!! screen.
function openDonDeckScreen() {
  resetDonBuild();
  hideAddDonCardForm();
  renderDonCardPool();
  renderDonDeckCurrent();
  renderDonDeckList();
}

function resetDonBuild() {
  donBuild = { editId: "", cards: [] };
  if (el.donDeckName) el.donDeckName.value = "";
  if (el.donDeckEditId) el.donDeckEditId.value = "";
  if (el.cancelDonDeckEdit) el.cancelDonDeckEdit.hidden = true;
  if (el.saveDonDeck) el.saveDonDeck.textContent = "Save Deck";
  if (el.donDeckStatus) el.donDeckStatus.textContent = "Ready";
  renderDonDeckCurrent();
}

// ── Adding a DON!! card to the shared pool ────────────────────────────────
function showAddDonCardForm() {
  if (!el.addDonCardForm) return;
  el.addDonCardForm.hidden = false;
  if (el.donCardName) el.donCardName.value = "";
  if (el.donCardArtUrl) el.donCardArtUrl.value = "";
  if (el.donCardArtImage) el.donCardArtImage.value = "";
  if (el.donCardStatus) el.donCardStatus.textContent = "";
  el.donCardArtUrl?.focus();
}

function hideAddDonCardForm() {
  if (el.addDonCardForm) el.addDonCardForm.hidden = true;
}

async function saveDonCard(event) {
  event.preventDefault();
  const name = (el.donCardName?.value || "").trim();
  const file = el.donCardArtImage?.files?.[0];
  const url = (el.donCardArtUrl?.value || "").trim();
  if (!file && !url) { toast("Add an image URL or upload a file for the DON!! card"); return; }

  if (el.donCardStatus) el.donCardStatus.textContent = "Saving image…";
  let image = "";
  try {
    if (file) image = await readFileAsDataUrl(file);
    else {
      image = await fetchRemoteImageAsDataUrl(url); // permanent copy
      if (!image && isExpiringImageUrl(url)) {
        toast("That image link expires within a day and couldn't be copied — upload the file instead so it stays.");
        if (el.donCardStatus) el.donCardStatus.textContent = "";
        return;
      }
      image = image || url;
    }
  } catch { image = url; }
  if (!image) { toast("Could not read that image"); if (el.donCardStatus) el.donCardStatus.textContent = ""; return; }

  // Compress the art exactly like the card creator does before saving. An
  // UPLOADED file becomes a full-resolution base64 data URL that can be several
  // megabytes - too big for the shared write to store, which is why file-based
  // DON!! uploads got stuck/vanished while image URLs (a short string, or a
  // proxied+shrunk copy) worked fine. compressImageDataUrl leaves plain URLs
  // untouched, so URL uploads behave exactly as before.
  if (el.donCardStatus) el.donCardStatus.textContent = "Optimizing image…";
  image = await compressImageDataUrl(image);

  // A unique DON!! card number; the id/cardNumber convention matches other cards.
  // Store the RAW card shape (with `image`, like creationCardFromForm) - NOT a
  // pre-normalized one - so the art survives the save→reload round-trip
  // (normalizeCard reads raw.image on load).
  const cardNumber = `DON-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  const card = {
    id: cardNumber,
    cardNumber,
    name: name || "DON!!",
    category: "character",
    cardType: "character",
    color: "colorless",
    colors: ["colorless"],
    image,
    altArt: "",
    collection: DON_COLLECTION,
    donCard: true,
    imported: true,
    importedAt: new Date().toISOString(),
    untapId: cardNumber
  };

  // Show it in the pool IMMEDIATELY, before any network call, so it can never
  // seem to "not appear" while the shared library round-trips.
  const normalized = normalizeCard(card);
  const ensureInPool = () => {
    if (!state.cards.some(c => cardLibraryKey(c) === cardLibraryKey(normalized))) {
      state.cards.push(normalized);
    }
  };
  ensureInPool();
  hideAddDonCardForm();
  renderDonCardPool();

  // Publish to the shared library, but NEVER let a stalled write hang the UI on
  // "Publishing…" forever (which is what made uploads look permanently stuck).
  // Race it against a timeout; whatever happens, the card is also saved to this
  // device below, so it survives a reload and can be used to build a DON!! deck.
  if (el.donCardStatus) el.donCardStatus.textContent = "Publishing…";
  let result = null;
  try {
    result = await Promise.race([
      publishSingleCard(card),
      new Promise((_, reject) => setTimeout(() => reject(new Error("publish-timeout")), 15000))
    ]);
  } catch (error) {
    console.warn("DON!! card publish stalled or failed:", error);
  }

  // If it didn't make it to the shared library, guarantee a device-local copy so
  // it can't vanish on reload. (publishSingleCard already writes locally when it
  // returns "local"; this also covers the timeout case, where it never returned.)
  if (result !== "shared") {
    try {
      const existing = (await loadProjectCards())
        .filter(other => projectCardKey(other) !== projectCardKey(card));
      if (saveProjectCardsLocally([...existing, card])) result = result || "local";
    } catch (error) {
      console.warn("Could not save DON!! card locally:", error);
    }
  }

  // Reconcile with the shared library in the background - don't block the status
  // (or the user) on it, since that reload is exactly what could stall.
  Promise.resolve(loadCardPool())
    .then(() => { ensureInPool(); renderDonCardPool(); })
    .catch(() => {});

  ensureInPool();
  renderDonCardPool();

  // ALWAYS resolve the status - never leave it stuck on "Publishing…".
  if (el.donCardStatus) {
    el.donCardStatus.textContent = result === "shared"
      ? "Added to the shared pool ✓"
      : "Saved on this device — shared library was unreachable";
  }
  toast(result === "shared"
    ? "DON!! card added to the shared pool"
    : "DON!! card saved (this device only)");
}

async function deleteDonCard(cardNumber) {
  const card = getDonPoolCards().find(c => c.cardNumber === cardNumber);
  if (!card) return;
  // Reuse the standard imported-card delete (confirm + shared-library removal +
  // pool reload), then refresh the DON!! screen.
  await deleteImportedCard(card);
  donBuild.cards = donBuild.cards.filter(c => c.n !== cardNumber);
  renderDonCardPool();
  renderDonDeckCurrent();
}

// ── Building a deck from the pool ─────────────────────────────────────────
function renderDonCardPool() {
  if (!el.donCardPool) return;
  const cards = getDonPoolCards();
  el.donCardPool.innerHTML = "";
  if (!cards.length) {
    el.donCardPool.innerHTML = `<div class="don-pool-empty">No DON!! cards yet — use “+ Add DON!! Card” to add art everyone can build with.</div>`;
    return;
  }
  cards.forEach(card => {
    const inDeck = donBuild.cards.filter(c => c.n === card.cardNumber).length;
    const tile = document.createElement("div");
    tile.className = "don-pool-card";
    tile.innerHTML = `
      <div class="don-pool-art">${card.imageUrl ? `<img src="${escapeAttr(card.imageUrl)}" alt="">` : `<span>ド!!</span>`}</div>
      <div class="don-pool-name"></div>
      <div class="don-pool-actions">
        <button class="red-button" type="button" data-add-donpool="${escapeAttr(card.cardNumber)}">Add${inDeck ? ` (${inDeck})` : ""}</button>
        <button class="ghost danger" type="button" data-del-donpool="${escapeAttr(card.cardNumber)}">✕</button>
      </div>`;
    tile.querySelector(".don-pool-name").textContent = card.name || "DON!!";
    el.donCardPool.appendChild(tile);
  });
}

function addDonCardToBuild(cardNumber) {
  if (donBuild.cards.length >= DON_DECK_MAX) { toast(`A DON!! deck holds at most ${DON_DECK_MAX} cards`); return; }
  const card = getDonPoolCards().find(c => c.cardNumber === cardNumber);
  if (!card) return;
  donBuild.cards.push({ n: card.cardNumber, art: card.imageUrl || "", name: card.name || "DON!!" });
  renderDonDeckCurrent();
  renderDonCardPool();
}

function removeDonCardFromBuild(index) {
  donBuild.cards.splice(index, 1);
  renderDonDeckCurrent();
  renderDonCardPool();
}

function renderDonDeckCurrent() {
  if (el.donDeckCount) el.donDeckCount.textContent = String(donBuild.cards.length);
  if (!el.donDeckCurrent) return;
  el.donDeckCurrent.innerHTML = "";
  if (!donBuild.cards.length) {
    el.donDeckCurrent.innerHTML = `<span class="don-deck-empty-hint">Add DON!! cards from the pool below (up to ${DON_DECK_MAX}).</span>`;
    return;
  }
  donBuild.cards.forEach((c, index) => {
    const chip = document.createElement("div");
    chip.className = "don-deck-chip";
    chip.innerHTML = `
      <div class="don-deck-chip-art">${c.art ? `<img src="${escapeAttr(c.art)}" alt="">` : `<span>ド!!</span>`}</div>
      <button class="don-deck-chip-remove" type="button" data-remove-donbuild="${index}" title="Remove">✕</button>`;
    el.donDeckCurrent.appendChild(chip);
  });
}

function clearDonBuild() {
  donBuild.cards = [];
  renderDonDeckCurrent();
  renderDonCardPool();
}

function saveDonDeck() {
  const name = (el.donDeckName?.value || "").trim();
  if (!name) { toast("Name your DON!! deck"); return; }
  if (!donBuild.cards.length) { toast("Add at least one DON!! card"); return; }

  const decks = getDonDecks();
  const existing = donBuild.editId ? decks.find(d => d.id === donBuild.editId) : null;
  const cards = donBuild.cards.map(c => ({ n: c.n, art: c.art || "", name: c.name || "DON!!" }));
  // savedAt lets the account sync tell which copy of a DON!! deck is newest (with
  // none, the cloud copy always won and an edit could be undone on the next load).
  const savedAt = new Date().toISOString();
  if (existing) {
    // Decks are matched by name across devices, so a rename retires the old name.
    if (existing.name && existing.name.toLowerCase() !== name.toLowerCase()) {
      rememberDeletedDeck(DON_DECKS_KEY, existing.name);
    }
    existing.name = name;
    existing.cards = cards;
    existing.savedAt = savedAt;
  } else {
    decks.push({ id: `don-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, cards, savedAt });
  }
  saveDonDecks(decks);
  const wasEditing = Boolean(existing);
  resetDonBuild();
  renderDonDeckList();
  toast(wasEditing ? "DON!! deck updated" : "DON!! deck saved");
}

function editDonDeck(id) {
  const deck = getDonDecks().find(d => d.id === id);
  if (!deck) return;
  donBuild = {
    editId: deck.id,
    cards: (deck.cards || []).map(c => ({ n: c.n, art: c.art || "", name: c.name || "DON!!" }))
  };
  if (el.donDeckName) el.donDeckName.value = deck.name || "";
  if (el.cancelDonDeckEdit) el.cancelDonDeckEdit.hidden = false;
  if (el.saveDonDeck) el.saveDonDeck.textContent = "Update Deck";
  if (el.donDeckStatus) el.donDeckStatus.textContent = "Editing…";
  renderDonDeckCurrent();
  renderDonCardPool();
  el.donDeckName?.focus();
}

// Record a deleted deck for the account sync, which otherwise only ever ADDS decks
// (a deleted deck came back from the cloud copy or from another device).
const DELETED_DECKS_KEY = "cc-deleted-decks-v1";
function rememberDeletedDeck(listKey, name) {
  try {
    const map = JSON.parse(localStorage.getItem(DELETED_DECKS_KEY) || "{}") || {};
    map[`${listKey}|${String(name || "").toLowerCase()}`] = Date.now();
    localStorage.setItem(DELETED_DECKS_KEY, JSON.stringify(map));
  } catch {}
  syncPush(DELETED_DECKS_KEY);
}

function deleteDonDeck(id) {
  const all = getDonDecks();
  const gone = all.find(d => d.id === id);
  const decks = all.filter(d => d.id !== id);
  if (gone) rememberDeletedDeck(DON_DECKS_KEY, gone.name);
  saveDonDecks(decks);
  if (getActiveDonDeckId() === id) setActiveDonDeckId("");
  renderDonDeckList();
  toast("DON!! deck deleted");
}

function useDonDeck(id) {
  setActiveDonDeckId(id || "");
  renderDonDeckList();
  const deck = getDonDecks().find(d => d.id === id);
  toast(id && deck ? `Using "${deck.name}" DON!! deck in games` : "Using standard DON!!");
}

function renderDonDeckList() {
  if (!el.donDeckList) return;
  const decks = getDonDecks();
  const activeId = getActiveDonDeckId();
  el.donDeckList.innerHTML = "";

  // The always-present standard option.
  const defaultRow = document.createElement("div");
  defaultRow.className = "don-deck-row" + (activeId ? "" : " active");
  defaultRow.innerHTML = `
    <div class="don-deck-art don-deck-art-default"><span>ド!!</span></div>
    <div class="don-deck-meta">
      <strong>Standard DON!!</strong>
      <small>10 DON!! · default art</small>
    </div>
    <div class="don-deck-row-actions">
      <button class="ghost" type="button" data-use-don="">${activeId ? "Use" : "In use"}</button>
    </div>`;
  el.donDeckList.appendChild(defaultRow);

  decks.forEach(deck => {
    const isActive = activeId === deck.id;
    const row = document.createElement("div");
    row.className = "don-deck-row" + (isActive ? " active" : "");
    const thumbs = (deck.cards || []).slice(0, 5)
      .map(c => c.art ? `<img src="${escapeAttr(c.art)}" alt="">` : `<span>ド!!</span>`).join("");
    row.innerHTML = `
      <div class="don-deck-art don-deck-art-stack">${thumbs || `<span>ド!!</span>`}</div>
      <div class="don-deck-meta">
        <strong></strong>
        <small>${(deck.cards || []).length} DON!!</small>
      </div>
      <div class="don-deck-row-actions">
        <button class="ghost" type="button" data-use-don="${deck.id}">${isActive ? "In use" : "Use"}</button>
        <button class="ghost" type="button" data-edit-don="${deck.id}">Edit</button>
        <button class="ghost" type="button" data-export-don="${deck.id}">Export</button>
        <button class="ghost danger" type="button" data-delete-don="${deck.id}">Delete</button>
      </div>`;
    row.querySelector(".don-deck-meta strong").textContent = deck.name || "DON!! deck";
    el.donDeckList.appendChild(row);
  });
}

function exportDonDeck(id) {
  const deck = getDonDecks().find(d => d.id === id);
  if (!deck) return;
  const payload = JSON.stringify({ type: "custom-don-deck", name: deck.name, cards: deck.cards });
  navigator.clipboard?.writeText(payload).then(
    () => toast("DON!! deck copied — share the text to let others import it"),
    () => window.prompt("Copy this DON!! deck code:", payload)
  );
}

function importDonDeckFromText() {
  const text = window.prompt("Paste a DON!! deck code:");
  if (!text) return;
  let data;
  try { data = JSON.parse(text.trim()); } catch { toast("That doesn't look like a DON!! deck code"); return; }
  if (!data || data.type !== "custom-don-deck" || !data.name || !Array.isArray(data.cards)) {
    toast("Invalid DON!! deck code"); return;
  }
  const decks = getDonDecks();
  decks.push({
    id: `don-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(data.name).slice(0, 60),
    cards: data.cards.slice(0, DON_DECK_MAX).map(c => ({
      n: String(c.n || ""),
      art: typeof c.art === "string" ? c.art : "",
      name: String(c.name || "DON!!").slice(0, 60)
    })),
    savedAt: new Date().toISOString()
  });
  saveDonDecks(decks);
  renderDonDeckList();
  toast(`Imported DON!! deck "${data.name}"`);
}

function loadImageSource(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // Needed so canvas pixel access (compression, OCR) works on remote images
    // from CORS-permitting hosts; ignored for data: URLs.
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load card image."));
    image.src = source;
  });
}

async function compressImageDataUrl(source) {
  if (!source?.startsWith("data:image/")) return source;
  try {
    const image = await loadImageSource(source);
    const scale = Math.min(
      1,
      IMPORT_IMAGE_MAX_WIDTH / image.naturalWidth,
      IMPORT_IMAGE_MAX_HEIGHT / image.naturalHeight
    );
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const compressed = canvas.toDataURL("image/webp", IMPORT_IMAGE_QUALITY);
    if (compressed.startsWith("data:image/webp") && compressed.length < source.length) {
      return compressed;
    }
    const jpeg = canvas.toDataURL("image/jpeg", IMPORT_IMAGE_QUALITY);
    return jpeg.length < source.length ? jpeg : source;
  } catch (error) {
    console.warn(error);
    return source;
  }
}

async function compressImportedCardImages(cards) {
  const compactCards = [];
  for (const card of cards) {
    if (String(card.image || "").startsWith("data:image/")) {
      compactCards.push({ ...card, image: await compressImageDataUrl(card.image) });
    } else {
      compactCards.push(card);
    }
  }
  return compactCards;
}

// Some card sites (Discord, Ultimate TCG Card Maker) hand out image URLs with a
// short-lived signed token - they load for a day, then 404 and the card goes
// blank. To make an imported card PERMANENT we pull its image NOW (while the
// token is still valid) and store a compressed copy inline, so it never depends
// on that link again.
//
// The image hosts don't send CORS headers, so a plain fetch/canvas is blocked.
// We route through a public image proxy (wsrv.nl) that fetches the image
// server-side and re-serves it WITH CORS, letting us read the bytes and inline
// them. Returns a data: URL, or null if the proxy/image is unreachable (caller
// then keeps the original URL as a best-effort fallback).
const IMAGE_PROXY = "https://wsrv.nl/";

// Card pictures are published as files with the site (the /art folder) instead of
// being stored inside the database, which they had filled.
const OWN_ART_PREFIX = "https://stewartlittlesbrother-wq.github.io/CustomCardCollectivev1.0/art/";
function isOwnArtUrl(url) {
  return typeof url === "string" && url.startsWith(OWN_ART_PREFIX);
}

// Image links that STOP WORKING on their own: Ultimate TCG Card Maker signs its
// picture URLs with a one-day token (utcgcm_media_token), Discord attachment links
// carry an expiry, and cloud-storage signed URLs (S3/GCS) are time-limited too.
// A card saved with one of these as its only picture goes blank within a day, which
// is exactly what happened to 105 of Rin's Jojo's cards. Anything that matches must
// either be copied into the card permanently or not be saved at all.
function isExpiringImageUrl(url) {
  const value = String(url || "");
  if (!/^https?:\/\//i.test(value)) return false;
  return /(?:^|\/\/)(?:[^/]*\.)?ultimatetcgcm\.com\//i.test(value)
    || /[?&]utcgcm_media_token=/i.test(value)
    || /(?:media|cdn)\.discordapp\.(?:net|com)/i.test(value)
    || /[?&](?:X-Amz-Signature|X-Goog-Signature)=/i.test(value)
    || (/[?&]Expires=/i.test(value) && /[?&]Signature=/i.test(value));
}

// Returns a data: URL, or null when the picture can't be copied. A refusal from the
// image's own site (403/404 - e.g. an already-expired link) can't be fixed by trying
// again, but a slow proxy, timeout or 5xx/429 can, so only those are retried.
async function fetchRemoteImageAsDataUrl(url, attempts = 3) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  // Data URLs and already-permanent hosts don't need proxying.
  if (url.startsWith("data:")) return url;
  // Our own picture files are already permanent - keep the link (copying one back
  // into the database is exactly what moving the pictures out was meant to stop).
  if (isOwnArtUrl(url)) return url;

  const proxied = `${IMAGE_PROXY}?url=${encodeURIComponent(url)}` +
    `&w=${IMPORT_IMAGE_MAX_WIDTH}&we&output=webp&q=82`;
  const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const last = attempt === attempts;
    try {
      const controller = new AbortController();
      // The proxy can take 8s+ for one picture, so 15s timed out on busy runs.
      const timeout = setTimeout(() => controller.abort(), 30000);
      const response = await fetch(proxied, { signal: controller.signal });
      clearTimeout(timeout);
      if (!response.ok) {
        if ((response.status >= 500 || response.status === 429) && !last) { await pause(800 * attempt); continue; }
        return null;
      }
      const blob = await response.blob();
      if (!blob.size || !/^image\//.test(blob.type)) return null;
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    } catch {
      // Timeout or a dropped connection: worth another try.
      if (!last) await pause(800 * attempt);
    }
  }
  return null;
}

// Copy many pictures at once, a few at a time. The proxy needs several seconds per
// picture, so doing a 100+ card import one image after another was painfully slow
// and pushed later images toward the timeout. Results line up with `urls`.
async function storeImagesPermanently(urls, onProgress, concurrency = 4) {
  const results = new Array(urls.length).fill(null);
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (;;) {
      const index = next++;
      if (index >= urls.length) return;
      results[index] = await fetchRemoteImageAsDataUrl(urls[index]);
      done++;
      if (onProgress) onProgress(done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}

function csvValues(value) {
  return String(value || "")
    .split(/[,/]/)
    .map(part => part.trim())
    .filter(Boolean);
}

function setSelectValueWithFallback(select, value) {
  if (!select) return;
  const normalized = String(value ?? "");

  if (normalized && ![...select.options].some(option => option.value === normalized)) {
    const option = document.createElement("option");
    option.value = normalized;
    option.textContent = normalized;
    select.appendChild(option);
  }

  select.value = normalized;
}

const EFFECT_BRICKS = {
  attachRestedDon: {
    label: "Attach Rested DON!!",
    type: "activateMain",
    actionId: "attachRestedDonToLeaderOrCharacter",
    fields: [
      ["timing", "Timing", "select", "activateMain", [["activateMain", "Activate: Main"], ["onPlay", "On Play"], ["whenAttacking", "When Attacking"]]],
      ["amount", "Amount", "number", 1],
      ["target", "Target", "select", "leaderOrCharacter", [["leaderOrCharacter", "Leader or Character"], ["character", "Character only"]]],
      ["oncePerTurn", "Once per turn", "checkbox", true],
      ["optional", "Optional / up to", "checkbox", true]
    ]
  },
  searchTopDeck: {
    label: "Search Top Deck",
    type: "onPlay",
    actionId: "lookTopCards",
    fields: [
      ["timing", "Timing", "select", "onPlay", [["onPlay", "On Play"], ["main", "Main"], ["trigger", "Trigger"]]],
      ["look", "Look at top", "number", 5],
      ["add", "Add up to", "number", 1],
      ["typeText", "Type contains", "text", ""],
      ["maxCost", "Cost or less", "number", ""],
      ["destination", "Rest go to", "select", "bottomDeck", [["bottomDeck", "Bottom deck"], ["trash", "Trash"], ["life", "Life"]]],
      ["thenDraw", "Then draw 1", "checkbox", false]
    ]
  },
  drawCards: {
    label: "Draw Cards",
    type: "onPlay",
    actionId: "drawCards",
    fields: [
      ["timing", "Timing", "select", "onPlay", [["onPlay", "On Play"], ["main", "Main"], ["activateMain", "Activate: Main"], ["endOfYourTurn", "End of Your Turn"]]],
      ["amount", "Amount", "number", 1],
      ["requiredName", "Requires character name", "text", ""],
      ["requiredAttachedDon", "Requires attached DON!!", "number", ""]
    ]
  },
  powerBoost: {
    label: "Power Boost",
    type: "main",
    actionId: "powerBoost",
    fields: [
      ["timing", "Timing", "select", "main", [["main", "Main"], ["counter", "Counter"], ["trigger", "Trigger"], ["yourTurn", "Your Turn"]]],
      ["target", "Target", "select", "leaderOrCharacter", [["leaderOrCharacter", "Leader or Character"], ["charactersWithDon", "Characters with DON!!"], ["self", "This card"]]],
      ["power", "Power", "number", 1000],
      ["duration", "Duration", "select", "turn", [["turn", "This turn"], ["battle", "This battle"]]],
      ["requiredTokens", "DON!! x", "number", ""]
    ]
  },
  koOpponent: {
    label: "K.O. Opponent Character",
    type: "main",
    actionId: "koOpponentCharacterByPower",
    fields: [
      ["timing", "Timing", "select", "main", [["main", "Main"], ["trigger", "Trigger"], ["whenAttacking", "When Attacking"]]],
      ["maxPower", "Power or less", "number", ""],
      ["maxCost", "Cost or less", "number", ""],
      ["keyword", "Keyword", "text", ""]
    ]
  },
  restCard: {
    label: "Rest / Ready Cards",
    type: "main",
    actionId: "restOpponentCardThenSetOwnCostActive",
    fields: [
      ["timing", "Timing", "select", "main", [["main", "Main"], ["counter", "Counter"]]],
      ["restOpponent", "Rest opponent card", "checkbox", true],
      ["setOwnActive", "Set own card active", "checkbox", false],
      ["maxCost", "Own cost or less", "number", ""]
    ]
  },
  playNamedFromHand: {
    label: "Play Named From Hand",
    type: "onPlay",
    actionId: "restDonPlayNamedCharacterFromHand",
    fields: [
      ["timing", "Timing", "select", "onPlay", [["onPlay", "On Play"], ["main", "Main"], ["whenAttacking", "When Attacking"]]],
      ["requiredName", "Name", "text", ""],
      ["costActiveDon", "Rest DON!! cost", "number", 1]
    ]
  },
  trashNamedReadySelf: {
    label: "Trash Named, Ready Self",
    type: "whenAttacking",
    actionId: "trashOwnNamedCharacterSetSourceActive",
    fields: [
      ["timing", "Timing", "select", "whenAttacking", [["whenAttacking", "When Attacking"], ["activateMain", "Activate: Main"]]],
      ["requiredName", "Name to trash", "text", ""],
      ["oncePerTurn", "Once per turn", "checkbox", true]
    ]
  },
  activateEventFromHand: {
    label: "Activate Event From Hand",
    type: "whenAttacking",
    actionId: "activateHamonEventFromHandThenDraw",
    fields: [
      ["timing", "Timing", "select", "whenAttacking", [["whenAttacking", "When Attacking"], ["activateMain", "Activate: Main"]]],
      ["typeText", "Event type", "text", "Hamon"],
      ["thenDraw", "Then draw 1", "checkbox", true]
    ]
  }
};

function parseEffectTextToBlocks(effectText, cardNumber) {
  const text = String(effectText || "").trim();

  if (!text) {
    return {
      effects: [],
      validation: { valid: true, errors: [], warnings: [] }
    };
  }

  try {
    const result = window.CustomEffectV2?.parseAndValidate
      ? window.CustomEffectV2.parseAndValidate(text, { cardNumber })
      : window.EffectBlockValidator?.parseAndValidate(text, { cardNumber });

    if (!result) {
      return {
        effects: [],
        validation: { valid: true, errors: [], warnings: [] }
      };
    }

    return {
      effects: result.valid ? result.effects : result.effects,
      validation: result.validation
    };
  } catch (error) {
    return {
      effects: [],
      validation: {
        valid: false,
        errors: [error.message],
        warnings: []
      }
    };
  }
}

function initializeEffectBlockEditor() {
  // Effect block editor disabled - effects saved as plain text only
}


function creationBlockEffectsForSave(cardNumber) {
  return {
    effects: [],
    validation: { valid: true, errors: [], warnings: [] }
  };
}

function effectTimingText(effect) {
  if (isCustomEffectV2(effect)) {
    return window.CustomEffectV2?.labelForEvent?.(effect.event?.type) || effect.event?.type || "Effect";
  }

  return timingLabel(effect?.timing?.type || effect?.type);
}

function targetText(effect, targetId) {
  const target = effect?.targets?.find(item => item.id === targetId);
  if (!target) return targetId || "no target";

  const player = {
    self: "your",
    opponent: "opponent's",
    any: "any"
  }[target.controller] || target.controller;
  const zone = {
    leader: "Leader",
    opponentLeader: "Leader",
    characters: "Characters",
    leaderOrCharacters: "Leader or Characters",
    stage: "Stage",
    hand: "hand",
    trash: "trash",
    deck: "deck",
    deckTop: "top deck",
    board: "board cards",
    source: "this card",
    don: "DON!!",
    activeDon: "active DON!!",
    restedDon: "rested DON!!",
    life: "life"
  }[target.zone] || target.zone;
  const amount = target.count?.max
    ? `${target.optional ? "up to " : ""}${target.count.max} `
    : "";
  const filters = target.filters?.length
    ? ` (${target.filters.map(filter => `${filter.field} ${filter.operator} ${filter.value}`).join(", ")})`
    : "";

  return `${amount}${player} ${zone}${filters}`;
}

function costText(cost) {
  const labels = {
    donMinus: `DON!! -${cost.amount ?? 1}`,
    restDon: `Rest ${cost.amount ?? 1} DON!!`,
    restThisCard: "Rest this card",
    trashThisCard: "Trash this card",
    trashCardsFromHand: `Trash ${cost.amount ?? 1} card(s) from hand`,
    discardCards: `Discard ${cost.amount ?? 1} card(s)`,
    returnDon: `Return ${cost.amount ?? 1} DON!!`,
    trashLife: `Trash ${cost.amount ?? 1} life`
  };

  return labels[cost.type] || cost.type;
}

function actionText(effect, action) {
  const target = isCustomEffectV2(effect)
    ? friendlyV2TargetText(effect, action.target)
    : targetText(effect, action.target);
  const duration = {
    untilEndOfTurn: "this turn",
    untilOpponentNextTurn: "opponent's next turn",
    duringBattle: "this battle",
    permanent: "the game"
  }[action.duration] || action.duration || "turn";
  const labels = {
    draw: `Draw ${action.amount ?? 1} card(s)`,
    ko: `K.O. ${target}`,
    rest: `Rest ${target}`,
    setActive: `Set ${target} active`,
    modifyPower: `Give ${target} ${Number(action.amount || 0) >= 0 ? "+" : ""}${action.amount ?? 0} power during ${duration}`,
    setPower: `Set ${target} power to ${action.amount ?? 0}${action.duration === "permanent" ? "" : ` during ${duration}`}`,
    giveKeyword: `Give ${target} ${action.keyword || "keyword"} during ${duration}`,
    addStatus: `Give ${target} ${statusText(action.status)} during ${duration}`,
    preventEvent: "Prevent the current event",
    addRestedDon: `Add ${action.amount ?? 1} rested DON!!`,
    setDonActive: `Set ${action.amount ?? 1} DON!! active`,
    returnDon: `Return ${action.amount ?? 1} DON!!`,
    chooseOne: `Choose one mode (${Array.isArray(action.options) ? action.options.length : 0} option(s))`,
    playFromHand: `Play ${target} from hand`,
    playFromTrash: `Play ${target} from trash`,
    playThisCard: "Play this card",
    addThisCardToHand: "Add this card to hand",
    activateMainEffect: "Activate this card's Main effect",
    trashTopDeck: `Trash top ${action.amount ?? 1} card(s) of deck`,
    trashSelectedHand: `Trash ${target} from hand`,
    opponentPlaceHandBottomDeck: `Place ${action.amount ?? 1} opponent hand card(s) on bottom deck`,
    addTrashToBottomDeck: `Put ${action.amount ?? 1} trash card(s) on bottom deck`,
    searchTopDeck: `Look at top ${action.amount ?? 1} card(s) of deck; choose ${target} to ${searchDestinationText(action.selectedDestination || "hand")}; rest to ${searchDestinationText(action.restDestination || "bottomDeck")}`,
    reveal: `Reveal ${target}`,
    addToHand: `Add ${target} to hand`,
    putRestBottomDeck: "Put the remaining cards on bottom deck",
    putRestTrash: "Put the remaining cards in trash",
    trashOpponentLife: `Trash ${action.amount ?? 1} opponent life`,
    healLife: `Add ${action.amount ?? 1} life`,
    trashThisCard: "Trash this card",
    bounceToHand: `Return ${target} to hand`,
    placeBottomDeck: `Place ${target} on bottom deck`,
    placeTrashBottomDeckSelected: `Place ${target} on bottom deck`,
    attachRestedDon: `Attach up to ${action.amount ?? 1} rested DON!! to ${target}`,
    playSelected: `Play ${target}`
  };

  const label = labels[action.type] || action.type;
  const conditions = Array.isArray(action.conditions) && action.conditions.length
    ? ` if ${action.conditions.map(conditionText).join(" and ")}`
    : "";

  return `${label}${conditions}`;
}

function statusText(status) {
  const labels = {
    cannotAttackLeader: "cannot attack leaders",
    cannotAttack: "cannot attack",
    cannotBlock: "cannot block",
    cannotBecomeActive: "cannot become active",
    cannotBeRested: "cannot be rested"
  };

  return labels[status] || status || "a restriction";
}

function searchDestinationText(destination) {
  return {
    hand: "hand",
    characterField: "field",
    trash: "trash",
    bottomDeck: "bottom deck",
    topDeck: "top deck",
    life: "life"
  }[destination] || destination || "hand";
}

function conditionText(condition = {}) {
  if (condition.type === "controlCardName") {
    return `you control ${condition.value}`;
  }

  if (condition.type === "leaderNameEquals") {
    return `your Leader is exactly ${condition.value}`;
  }

  if (condition.type === "leaderNameIncludes") {
    return `your Leader name includes ${condition.value}`;
  }

  if (condition.type === "selfControlsCharacterPower") {
    return `you control a Character with power ${condition.operator || ">="} ${condition.value}`;
  }

  if (condition.type === "opponentControlsCharacterPower") {
    return `opponent controls a Character with power ${condition.operator || ">="} ${condition.value}`;
  }

  const controller = condition.controller === "opponent" ? "opponent" : "you";
  const value = condition.value ?? condition.amount ?? "";
  const operator = condition.operator ? ` ${condition.operator}` : "";

  return `${controller} ${condition.field || condition.type}${operator}${value !== "" ? ` ${value}` : ""}`;
}

function friendlyV2TargetText(effect, targetId) {
  if (!targetId) return "no target";

  const selectionTarget = effect?.targets?.find(target => target.id === targetId);

  if (selectionTarget) {
    return window.CustomEffectV2?.labelForSelectionTarget?.(selectionTarget) || selectionTarget.label || "chosen card";
  }

  return window.CustomEffectV2?.labelForTarget?.(targetId) || targetId;
}

function v2EventDetailsText(effect) {
  if (effect?.event?.type !== "wouldBeKOd") return "";

  const target = effect.event.target || { controller: "self", zone: "characters" };
  const controller = {
    self: "your",
    opponent: "opponent's",
    any: "any"
  }[target.controller] || target.controller || "your";
  const zone = {
    characters: "Characters",
    leader: "Leader",
    leaderOrCharacters: "Leader or Characters",
    stage: "Stage",
    board: "board cards"
  }[target.zone] || target.zone || "Characters";
  const cause = {
    cardEffect: "by a card effect",
    battle: "by battle",
    any: "by any cause"
  }[effect.event.sourceType] || "by a card effect";

  return `Replaces: ${controller} ${zone} would be K.O.'d ${cause}`;
}


function importedCardFromForm(imageDataUrl) {
  const cardNumber = el.importCardNumber.value.trim() || nextImportedCardNumber();
  const category = normalizeCategory(el.importCategory.value);
  const effectText = el.importEffectText.value.trim();
  const parsedBlocks = parseEffectTextToBlocks(effectText, cardNumber);
  const colors = csvValues(el.importColors.value).map(color => color.toLowerCase());
  const keywords = csvValues(el.importKeywords.value);
  const costOrLife = el.importCost.value === "" ? "" : Number(el.importCost.value);
  const customEffectV2 = parsedBlocks.effects.filter(isCustomEffectV2);
  const oldEffectBlocks = parsedBlocks.effects.filter(isBlockEffect);

  return {
    id: cardNumber,
    cardNumber,
    name: el.importName.value.trim(),
    category,
    cardType: category,
    type: el.importTypes.value.trim(),
    color: colors.join(","),
    colors,
    cost: category === "leader" ? "" : costOrLife,
    life: category === "leader" ? costOrLife : "",
    power: el.importPower.value === "" ? "" : Number(el.importPower.value),
    counter: el.importCounter.value === "" ? "" : Number(el.importCounter.value),
    attribute: el.importAttribute.value.trim(),
    rarity: el.importRarity.value.trim(),
    keywords,
    effects: parsedBlocks.validation.valid && parsedBlocks.effects.length
      ? parsedBlocks.effects
      : effectText
        ? [{ id: `${cardNumber}-text`, type: "text", text: effectText }]
        : [],
    effect: effectText,
    customEffectV2: parsedBlocks.validation.valid ? customEffectV2 : [],
    effectBlocks: parsedBlocks.validation.valid ? oldEffectBlocks : [],
    image: imageDataUrl,
    importedAt: new Date().toISOString(),
    imported: true,
    needsCoding: true
  };
}

function initializeCardCreation() {
  if (el.creationCardNumber && !el.creationCardNumber.value.trim()) {
    el.creationCardNumber.value = nextImportedCardNumber();
  }
}



function timingLabel(timing) {
  return {
    onPlay: "On Play",
    main: "Main",
    activateMain: "Activate: Main",
    whenAttacking: "When Attacking",
    counter: "Counter",
    trigger: "Trigger",
    yourTurn: "Your Turn",
    endOfYourTurn: "End of Your Turn"
  }[timing] || "Effect";
}

const CARD_SCRIPT_EVENTS = {
  on_play: "onPlay",
  main: "main",
  activate_main: "activateMain",
  when_attacking: "whenAttacking",
  counter: "counter",
  trigger: "trigger",
  your_turn: "yourTurn",
  end_of_your_turn: "endOfYourTurn"
};


function quotedValue(command, keyword) {
  const pattern = new RegExp(`(?:^|\\s)${keyword}\\s+"([^"]+)"`, "i");
  return (command.match(pattern) || [])[1] || "";
}

function numberAfter(command, keyword, fallback = "") {
  const pattern = new RegExp(`${keyword}\\s*(\\d+)`, "i");
  const value = (command.match(pattern) || [])[1];
  return value === undefined ? fallback : Number(value);
}

function unquotedToken(command, keyword) {
  const pattern = new RegExp(`(?:^|\\s)${keyword}\\s+([^\\s]+)`, "i");
  return (command.match(pattern) || [])[1] || "";
}

function expandFriendlyCardScript(script) {
  const lines = String(script || "").split(/\r?\n/);
  const output = [];
  let friendlyBlock = null;

  const flushFriendlyBlock = () => {
    if (!friendlyBlock) return;
    output.push(...translateFriendlyBlock(friendlyBlock.type, friendlyBlock.lines));
    friendlyBlock = null;
  };

  lines.forEach(rawLine => {
    const line = rawLine.trim();
    const eventMatch = line.match(/^([a-z_]+)(?:\s+([^:]+))?:\s*$/i);
    const friendlyLabel = line.match(/^([a-z ]+):\s*$/i);

    if (eventMatch && CARD_SCRIPT_EVENTS[eventMatch[1]]) {
      flushFriendlyBlock();
      output.push(rawLine);
      return;
    }

    if (friendlyLabel) {
      const label = friendlyLabel[1].toLowerCase().replace(/\s+/g, "_");
      const blockType = {
        search: "search",
        set_don_active: "setDonActive",
        set_active_don: "setDonActive",
        rest_don_cost: "restDonCost",
        cannot_play: "cannotPlay",
        attach_rested_don: "attachRestedDon",
        give_keyword: "giveKeyword",
        trash_from_hand: "trashFromHand",
        place_opponent_card: "placeOpponentCard",
        if_no_card_played: "ifNoCardPlayed",
        play_from_hand: "playFromHand",
        draw: "draw",
        power: "power",
        ko: "ko",
        rest: "rest",
        play: "play",
        use_event: "useEvent",
        activate_event: "useEvent",
        return: "return",
        trash_named: "trashNamed",
        trash_self: "trashSelf",
        ready_self: "readySelf",
        ready: "ready"
      }[label];

      if (blockType) {
        flushFriendlyBlock();
        friendlyBlock = { type: blockType, lines: [] };
        return;
      }
    }

    if (friendlyBlock) {
      friendlyBlock.lines.push(line);
      return;
    }

    output.push(rawLine);
  });

  flushFriendlyBlock();
  return output.join("\n");
}

function translateFriendlyBlock(type, lines) {
  const text = lines.join(" ");
  const lower = text.toLowerCase();

  if (type === "search") {
    const top = (text.match(/\btop\s+(\d+)/i) || [])[1] || 5;
    const reveal = text.match(/\breveal\s+(?:(up\s*to|up_to)\s+)?(\d+)/i);
    const add = text.match(/\badd\s+(?:(up\s*to|up_to)\s+)?(\d+)/i);
    const addAmount = (reveal || add || [])[2] || 1;
    const addMode = (reveal?.[1] || add?.[1]) ? "add_up_to" : "add";
    const toLine = lines.find(line => /\bto field\b/i.test(line) || /\bto\s+(hand|life|trash|character field|character_field|field|play)\b/i.test(line)) || "";
    const restLine = lines.find(line => /\bsend rest to\b/i.test(line) || /\brest_to\b/i.test(line)) || "";
    const toField = (toLine.match(/\bto field\s*:?\s*([a-z_ ]+)/i) || toLine.match(/\bto\s+(hand|life|trash|character field|character_field|field|play)/i) || [])[1] || "hand";
    const restTo = (restLine.match(/\bsend rest to\s+([a-z_]+)/i) || restLine.match(/\brest_to\s+([a-z_]+)/i) || [])[1] || "bottom_deck";
    const filters = searchFilterCommandParts(text).join(" ");
    const grantKeyword = (text.match(/\bgains?\s+([a-z ]+?)(?=\s|$)/i) || [])[1];
    return [`  search_top ${top} ${addMode} ${addAmount}${filters ? ` ${filters}` : ""} to ${toField.trim().replace(/\s+/g, "_")}${grantKeyword ? ` grant_keyword "${grantKeyword.trim()}"` : ""} rest_to ${restTo.trim().replace(/\s+/g, "_")}`];
  }

  if (type === "setDonActive") {
    return [`  set_active_don up_to ${Number((text.match(/(\d+)/) || [])[1] || 1)}`];
  }

  if (type === "cannotPlay") {
    const cardType = lower.includes("event")
      ? "event"
      : lower.includes("stage")
        ? "stage"
        : lower.includes("leader")
          ? "leader"
          : "character";
    return [`  lock_play ${cardType} this_turn`];
  }

  if (type === "restDonCost") {
    return [`  rest_don_cost ${Number((text.match(/(\d+)/) || [])[1] || 1)}`];
  }

  if (type === "attachRestedDon") {
    const amount = Number((text.match(/(?:up\s*to|up_to|exactly)?\s*(\d+)/i) || [])[1] || 1);
    const target = lower.includes("characters") && !lower.includes("leader")
      ? "characters"
      : lower.includes("character") && !lower.includes("leader")
        ? "character"
        : "leader_or_character";
    return [`  attach_rested_don up_to ${amount} to ${target}`];
  }

  if (type === "giveKeyword") {
    const keyword = (text.match(/\bkeyword\s+["{[]?([^"\]}]+)["}\]]?/i) || text.match(/\b(unblockable|rush|blocker|double attack|banish)\b/i) || [])[1] || "unblockable";
    const target = lower.includes("opponent")
      ? "opponent_card"
      : lower.includes("leader") && !lower.includes("character")
        ? "leader"
        : "own_card";
    const duration = lower.includes("battle") ? "battle" : "turn";
    return [`  give_keyword target ${target} keyword "${keyword.trim()}" duration ${duration}`];
  }

  if (type === "trashFromHand") {
    return [`  trash_from_hand ${Number((text.match(/(\d+)/) || [])[1] || 1)}`];
  }

  if (type === "placeOpponentCard") {
    const filters = searchFilterCommandParts(text).join(" ");
    const destination = lower.includes("top_or_bottom") || lower.includes("top or bottom")
      ? "top_or_bottom_deck"
      : lower.includes("top")
        ? "top_deck"
        : "bottom_deck";
    return [`  place_opponent_card${filters ? ` ${filters}` : ""} to ${destination}`];
  }

  if (type === "ifNoCardPlayed") {
    return ["  if_no_card_played"];
  }

  if (type === "playFromHand") {
    const amount = (text.match(/(?:up\s*to|up_to)?\s*(\d+)/i) || [])[1] || 1;
    const filters = searchFilterCommandParts(text).join(" ");
    const toLine = lines.find(line => /\bto\s+(hand|life|trash|character field|character_field|field|play)\b/i.test(line)) || "";
    const toField = (toLine.match(/\bto\s+(hand|life|trash|character field|character_field|field|play)/i) || [])[1] || "character_field";
    return [`  play_from_hand up_to ${amount}${filters ? ` ${filters}` : ""} to ${toField.trim().replace(/\s+/g, "_")}`];
  }

  if (type === "draw") {
    return [`  draw ${Number((text.match(/(\d+)/) || [])[1] || 1)}`];
  }

  if (type === "power") {
    const power = (text.match(/[+＋]\s*(\d+)/) || [])[1] || (text.match(/(\d+)\s*power/i) || [])[1] || 1000;
    const duration = lower.includes("battle") ? "battle" : "turn";
    const target = lower.includes("target leader") && !lower.includes("character")
      ? "leader"
      : "leader_or_character";
    return [`  power target ${target} +${power} duration ${duration}`];
  }

  if (type === "ko") {
    const filters = searchFilterCommandParts(text).join(" ");
    return [`  ko_opponent${filters ? ` ${filters}` : ""}`];
  }

  if (type === "rest") {
    return ["  rest_opponent card"];
  }

  if (type === "ready") {
    const cost = (text.match(/cost\s*(?:<=|or less|less than or equal to)?\s*(\d+)/i) || [])[1] || "";
    return [`  set_own_active${cost ? ` cost_or_less ${cost}` : ""}`];
  }

  if (type === "play") {
    const name = (text.match(/\[([^\]]+)\]/) || text.match(/"([^"]+)"/) || [])[1] || "Card Name";
    const restDon = (text.match(/rest\s+(\d+)\s+don/i) || [])[1] || 0;
    return [`  play_named "${name}" from hand rest_don ${restDon}`];
  }

  if (type === "useEvent") {
    const eventType = (text.match(/\{([^}]+)\}/) || text.match(/"([^"]+)"/) || [])[1] || "Hamon";
    return [`  activate_event_type "${eventType}" from hand${lower.includes("draw") ? " then_draw" : ""}`];
  }

  if (type === "return") {
    const cost = (text.match(/cost\s*(?:<=|or less|less than or equal to)?\s*(\d+)/i) || [])[1] || 3;
    return [`  return_opponent_character cost_or_less ${cost}`];
  }

  if (type === "trashNamed") {
    const name = (text.match(/\[([^\]]+)\]/) || text.match(/"([^"]+)"/) || [])[1] || "Card Name";
    return [`  trash_named "${name}"`];
  }

  if (type === "trashSelf") {
    return ["  trash_self"];
  }

  if (type === "readySelf") {
    return ["  ready_self"];
  }

  return lines.map(line => `  ${line}`);
}

function searchFilterCommandParts(text) {
  const parts = [];
  const quote = value => `"${String(value).replace(/"/g, "")}"`;
  const filterPatterns = [
    ["type", /\b(?:type|subtype)\s+(?:includes?|=|is)?\s*["{[]([^"}\]]+)["}\]]/ig],
    ["type", /\b(?:type|subtype)\s+(?:includes?|=|is)?\s*([a-z][a-z0-9 /-]*?)(?=\s+(?:cost|power|counter|life|color|card type|card_type|category|name|rarity|set|attribute|keyword)\b|$)/ig],
    ["color", /\bcolor\s+(?:=|is)?\s*"?([a-z]+)"?/ig],
    ["card_type", /\b(?:card type|card_type|category)\s+(?:=|is)?\s*"?([a-z]+)"?/ig],
    ["attribute", /\battribute\s+(?:=|is)?\s*"?([a-z]+)"?/ig],
    ["keyword", /\bkeyword\s+(?:includes?|=|is)?\s*"?([a-z ]+?)"?(?=\s+(?:cost|power|counter|color|type|card|name|rarity|set|attribute)\b|$)/ig],
    ["name", /\bname\s+(?:includes?|=|is)?\s*["[]([^"\]]+)["\]]/ig],
    ["name_not", /\bname\s+(?:not|!=|other than)\s*["[]([^"\]]+)["\]]/ig],
    ["rarity", /\brarity\s+(?:=|is)?\s*"?([a-z]+)"?/ig],
    ["set", /\bset\s+(?:=|is)?\s*"?([a-z0-9-]+)"?/ig]
  ];

  filterPatterns.forEach(([key, pattern]) => {
    let match;
    while ((match = pattern.exec(text)) !== null) {
      parts.push(`${key} ${quote(match[1].trim())}`);
    }
  });

  [
    ["cost_or_less", /\bcost\s*(?:<=|≤|or less|less than or equal to)\s*(\d+)/i],
    ["cost_at_least", /\bcost\s*(?:>=|≥|or more|at least)\s*(\d+)/i],
    ["power_or_less", /\bpower\s*(?:<=|≤|or less|less than or equal to)\s*(\d+)/i],
    ["power_at_least", /\bpower\s*(?:>=|≥|or more|at least)\s*(\d+)/i],
    ["counter_or_less", /\bcounter\s*(?:<=|≤|or less|less than or equal to)\s*(\d+)/i],
    ["counter_at_least", /\bcounter\s*(?:>=|≥|or more|at least)\s*(\d+)/i],
    ["life_or_less", /\blife\s*(?:<=|≤|or less|less than or equal to)\s*(\d+)/i],
    ["life_at_least", /\blife\s*(?:>=|≥|or more|at least)\s*(\d+)/i]
  ].forEach(([key, pattern]) => {
    const value = (text.match(pattern) || [])[1];
    if (value !== undefined) parts.push(`${key} ${value}`);
  });

  if (/\bno counter\b|\bwithout counter\b/i.test(text)) parts.push("counter 0");
  return parts;
}

function parseSearchCommand(command) {
  const quoted = key => quotedValue(command, key) || unquotedToken(command, key);

  return {
    amount: numberAfter(command, "search_top", 5),
    add: numberAfter(command, "add_up_to", numberAfter(command, "add", 1)),
    typeText: quoted("type"),
    color: quoted("color"),
    cardTypeFilter: quoted("card_type"),
    attributeFilter: quoted("attribute"),
    keyword: quoted("keyword"),
    nameIncludes: quoted("name"),
    nameNot: quoted("name_not"),
    rarityFilter: quoted("rarity"),
    setFilter: quoted("set"),
    grantKeyword: quoted("grant_keyword"),
    maxCost: numberAfter(command, "cost_or_less", ""),
    minCost: numberAfter(command, "cost_at_least", ""),
    maxPower: numberAfter(command, "power_or_less", ""),
    minPower: numberAfter(command, "power_at_least", ""),
    maxCounter: numberAfter(command, "counter_or_less", ""),
    minCounter: numberAfter(command, "counter_at_least", ""),
    exactCounter: numberAfter(command, "\\bcounter", ""),
    maxLife: numberAfter(command, "life_or_less", ""),
    minLife: numberAfter(command, "life_at_least", ""),
    toField: quoted("to") || unquotedToken(command, "to") || "hand",
    destination: quoted("rest_to") || unquotedToken(command, "rest_to") || "bottomDeck"
  };
}

function parseRestDonCostCommand(command) {
  return Math.max(0, Number((String(command || "").match(/rest_don_cost\s+(\d+)/i) || [])[1] || 0));
}

function parseGiveKeywordCommand(command) {
  return {
    target: unquotedToken(command, "target") || "own_card",
    keyword: quotedValue(command, "keyword") || unquotedToken(command, "keyword") || "unblockable",
    duration: unquotedToken(command, "duration") || "turn"
  };
}

function parseTrashFromHandCommand(command) {
  return Math.max(1, Number((String(command || "").match(/trash_from_hand\s+(\d+)/i) || [])[1] || 1));
}

function parsePlaceOpponentCardCommand(command) {
  const filters = parseSearchCommand(`search_top 0 add 1 ${String(command || "").replace(/^place_opponent_card\s*/i, "")}`);

  return {
    ...filters,
    destination: unquotedToken(command, "to") || quotedValue(command, "to") || "bottom_deck"
  };
}

function parsePlayFromHandCommand(command) {
  const search = parseSearchCommand(`search_top 0 add ${numberAfter(command, "up_to", 1)} ${String(command || "").replace(/^play_from_hand\s*/i, "")}`);

  return {
    ...search,
    amount: numberAfter(command, "up_to", 1),
    toField: unquotedToken(command, "to") || quotedValue(command, "to") || "character_field"
  };
}

function parseCardScript(script, cardNumber) {
  const lines = expandFriendlyCardScript(script).split(/\r?\n/);
  const blocks = [];
  const errors = [];
  let current = null;

  const finishBlock = () => {
    if (current) blocks.push(current);
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;

    const eventMatch = line.match(/^([a-z_]+)(?:\s+([^:]+))?:\s*$/i);
    if (eventMatch && CARD_SCRIPT_EVENTS[eventMatch[1]]) {
      finishBlock();
      current = {
        eventKey: eventMatch[1],
        type: CARD_SCRIPT_EVENTS[eventMatch[1]],
        modifiers: String(eventMatch[2] || "").toLowerCase(),
        commands: []
      };
      return;
    }

    if (!current) {
      errors.push(`Line ${index + 1}: start with an event block like on_play:`);
      return;
    }

    current.commands.push(line);
  });

  finishBlock();

  if (!blocks.length && String(script || "").trim()) {
    errors.push("No event blocks found. Try on_play:, main:, activate_main:, or when_attacking:.");
  }

  const effects = blocks.flatMap((block, index) => {
    const effect = effectFromScriptBlock(block, cardNumber, index, errors);
    return Array.isArray(effect) ? effect : [effect];
  });
  return { effects: effects.filter(Boolean), errors };
}

function scriptBlockText(block) {
  const label = timingLabel(block.type);
  return `${label}${block.modifiers.includes("once_per_turn") ? " Once Per Turn" : ""}: ${block.commands.join(" Then, ")}`;
}

function effectFromScriptBlock(block, cardNumber, index, errors) {
  const commands = block.commands.map(command => command.toLowerCase());
  const rawCommands = block.commands;
  const base = {
    id: `${cardNumber}-script-${index + 1}`,
    type: block.type,
    text: scriptBlockText(block),
    oncePerTurn: block.modifiers.includes("once_per_turn")
  };

  const setDonCommand = rawCommands.find(command => /^set_active_don\b/i.test(command));
  const attachCommand = rawCommands.find(command => /^attach_rested_don\b/i.test(command));
  const searchCommand = rawCommands.find(command => /^search_top\b/i.test(command));
  const drawCommand = rawCommands.find(command => /^draw\b/i.test(command));
  const lockCommand = rawCommands.find(command => /^lock_play\b/i.test(command));
  const playNamedCommand = rawCommands.find(command => /^play_named\b/i.test(command));
  const activateEventCommand = rawCommands.find(command => /^activate_event_type\b/i.test(command));
  const trashNamedCommand = rawCommands.find(command => /^trash_named\b/i.test(command));
  const trashSelfCommand = rawCommands.find(command => /^trash_self\b/i.test(command));
  const readySelfCommand = rawCommands.find(command => /^ready_self\b/i.test(command));
  const koCommand = rawCommands.find(command => /^ko_opponent\b/i.test(command));
  const restCommand = rawCommands.find(command => /^rest_opponent\b/i.test(command));
  const powerCommand = rawCommands.find(command => /^power\b/i.test(command));
  const returnCommand = rawCommands.find(command => /^return_opponent_character\b/i.test(command));
  const setOwnActiveCommand = rawCommands.find(command => /^set_own_active\b/i.test(command));
  const restDonCostCommand = rawCommands.find(command => /^rest_don_cost\b/i.test(command));
  const giveKeywordCommand = rawCommands.find(command => /^give_keyword\b/i.test(command));
  const trashFromHandCommand = rawCommands.find(command => /^trash_from_hand\b/i.test(command));
  const placeOpponentCardCommand = rawCommands.find(command => /^place_opponent_card\b/i.test(command));
  const ifNoCardPlayedCommand = rawCommands.find(command => /^if_no_card_played\b/i.test(command));
  const playFromHandCommand = rawCommands.find(command => /^play_from_hand\b/i.test(command));

  if (drawCommand && searchCommand) {
    const drawIndex = rawCommands.indexOf(drawCommand);
    const searchIndex = rawCommands.indexOf(searchCommand);
    const drawEffect = {
      ...base,
      id: `${base.id}-draw`,
      text: `${timingLabel(block.type)}: ${drawCommand}`,
      actionId: "drawCards",
      amount: numberAfter(drawCommand, "draw", 1)
    };
    const searchBlock = {
      ...block,
      commands: rawCommands.filter(command => command !== drawCommand)
    };
    const searchEffect = effectFromScriptBlock(searchBlock, cardNumber, `${index + 1}-search`, errors);
    const ordered = drawIndex < searchIndex
      ? [drawEffect, searchEffect]
      : [searchEffect, drawEffect];

    return ordered.filter(Boolean);
  }

  if (setDonCommand && lockCommand) {
    return {
      ...base,
      actionId: "setActiveDonThenLockCardType",
      amount: numberAfter(setDonCommand, "up_to", 1),
      lockCardType: lockCommand.toLowerCase().includes("event")
        ? "event"
        : lockCommand.toLowerCase().includes("stage")
          ? "stage"
          : "character"
    };
  }

  if (trashSelfCommand && restCommand) {
    return {
      ...base,
      actionId: "trashSelfThenRestOpponentCard"
    };
  }

  if (trashSelfCommand) {
    return {
      ...base,
      actionId: "trashSelf"
    };
  }

  if (searchCommand && ifNoCardPlayedCommand && playFromHandCommand) {
    const search = parseSearchCommand(searchCommand);
    const fallback = parsePlayFromHandCommand(playFromHandCommand);

    return {
      ...base,
      actionId: "searchPlayOrPlayFromHand",
      ...search,
      fallbackTypeText: fallback.typeText,
      fallbackColor: fallback.color,
      fallbackCardTypeFilter: fallback.cardTypeFilter || "character",
      fallbackAttributeFilter: fallback.attributeFilter,
      fallbackKeyword: fallback.keyword,
      fallbackNameIncludes: fallback.nameIncludes,
      fallbackNameNot: fallback.nameNot,
      fallbackMaxCost: fallback.maxCost,
      fallbackMinCost: fallback.minCost,
      fallbackToField: fallback.toField,
      fallbackAmount: fallback.amount
    };
  }

  if (restDonCostCommand && giveKeywordCommand) {
    const keywordEffect = parseGiveKeywordCommand(giveKeywordCommand);

    return {
      ...base,
      actionId: "restDonGiveKeyword",
      costActiveDon: parseRestDonCostCommand(restDonCostCommand),
      ...keywordEffect
    };
  }

  if (trashFromHandCommand && powerCommand) {
    return {
      ...base,
      actionId: "trashHandThenPower",
      trashCount: parseTrashFromHandCommand(trashFromHandCommand),
      powerModifier: numberAfter(powerCommand, "\\+", 1000),
      target: unquotedToken(powerCommand, "target") || "leader_or_character",
      duration: unquotedToken(powerCommand, "duration") || (block.type === "counter" ? "battle" : "turn")
    };
  }

  if (restDonCostCommand && placeOpponentCardCommand) {
    const place = parsePlaceOpponentCardCommand(placeOpponentCardCommand);

    return {
      ...base,
      actionId: "restDonPlaceOpponentCardOnDeck",
      costActiveDon: parseRestDonCostCommand(restDonCostCommand),
      ...place
    };
  }

  if (setDonCommand) {
    return {
      ...base,
      actionId: "setActiveDon",
      amount: numberAfter(setDonCommand, "up_to", 1)
    };
  }

  if (attachCommand) {
    const amount = numberAfter(attachCommand, "up_to", numberAfter(attachCommand, "exactly", 1));
    const toCharacters = attachCommand.toLowerCase().includes("to characters");
    if (toCharacters && drawCommand) {
      return {
        ...base,
        actionId: "attachRestedDonToCharactersThenDraw",
        amount
      };
    }

    return {
      ...base,
      actionId: "attachRestedDonToLeaderOrCharacter",
      amount,
      optional: attachCommand.toLowerCase().includes("up_to")
    };
  }

  if (searchCommand) {
    const search = parseSearchCommand(searchCommand);

    return {
      ...base,
      actionId: drawCommand ? "lookTopFiveTypeThenDrawOne" : "lookTopFiveTypeAddOne",
      ...search
    };
  }

  if (playNamedCommand) {
    return {
      ...base,
      actionId: "restDonPlayNamedCharacterFromHand",
      requiredName: quotedValue(playNamedCommand, "play_named"),
      costActiveDon: numberAfter(playNamedCommand, "rest_don", 1),
      optional: true
    };
  }

  if (activateEventCommand) {
    return {
      ...base,
      actionId: "activateHamonEventFromHandThenDraw",
      typeText: quotedValue(activateEventCommand, "activate_event_type") || "Hamon",
      optional: true
    };
  }

  if (trashNamedCommand && readySelfCommand) {
    return {
      ...base,
      actionId: "trashOwnNamedCharacterSetSourceActive",
      requiredName: quotedValue(trashNamedCommand, "trash_named")
    };
  }

  if (powerCommand && returnCommand) {
    return {
      ...base,
      actionId: "turnPowerThenBounceCostCharacter",
      powerModifier: numberAfter(powerCommand, "\\+", 3000),
      maxCost: numberAfter(returnCommand, "cost_or_less", 3)
    };
  }

  if (restCommand && setOwnActiveCommand) {
    return {
      ...base,
      actionId: "restOpponentCardThenSetOwnCostActive",
      maxCost: numberAfter(setOwnActiveCommand, "cost_or_less", 5)
    };
  }

  if (restCommand) {
    return {
      ...base,
      actionId: "restOpponentCard"
    };
  }

  if (koCommand) {
    const maxCost = numberAfter(koCommand, "cost_or_less", "");
    const maxPower = numberAfter(koCommand, "power_or_less", "");
    return {
      ...base,
      actionId: maxCost !== "" ? "koOpponentCharacterByCostAndKeyword" : "koOpponentCharacterByPower",
      maxCost,
      maxPower,
      keyword: quotedValue(koCommand, "keyword")
    };
  }

  if (drawCommand) {
    return {
      ...base,
      actionId: "drawCards",
      amount: numberAfter(drawCommand, "draw", 1)
    };
  }

  if (powerCommand) {
    return {
      ...base,
      actionId: block.type === "counter" ? "leaderOrCharacterCounterPower" : "leaderOrCharacterTriggerPower",
      powerModifier: numberAfter(powerCommand, "\\+", 1000)
    };
  }

  errors.push(`${timingLabel(block.type)} has commands I can save as text, but cannot play yet: ${rawCommands.join(", ")}`);
  return {
    ...base
  };
}


function suggestCardScriptFromText(text) {
  const lower = String(text || "").toLowerCase();
  const lines = [];
  const event = lower.includes("when attacking")
    ? "when_attacking once_per_turn:"
    : lower.includes("activate:main") || lower.includes("activate: main")
      ? "activate_main once_per_turn:"
      : lower.includes("counter")
        ? "counter:"
        : lower.includes("main")
          ? "main:"
          : "on_play:";

  lines.push(event);

  if (lower.includes("set up to") && lower.includes("don") && lower.includes("active")) {
    lines.push("Set DON Active:");
    lines.push(`  Up to ${Number((lower.match(/set up to\s+(\d+)/) || [])[1] || 1)}`);
  }

  if (lower.includes("cannot play character")) {
    lines.push("Cannot Play:");
    lines.push("  character");
    lines.push("  this turn");
  }

  if (lower.includes("attach") && lower.includes("rested don")) {
    const amount = Number((lower.match(/up to\s+(\d+)/) || [])[1] || 1);
    const target = lower.includes("characters in any way") || lower.includes("to your characters")
      ? "characters"
      : "leader_or_character";
    lines.push("Attach Rested DON:");
    lines.push(`  Up to ${amount}`);
    lines.push(`  To ${target}`);
  }

  if (lower.includes("look at the top")) {
    const look = Number((lower.match(/top\s+(\d+)/) || [])[1] || 5);
    const add = Number((lower.match(/up to\s+(\d+)/) || [])[1] || 1);
    const type = (text.match(/[{\[]([^}\]]+)[}\]]/) || [])[1] || "";
    const cost = (lower.match(/cost\s+(\d+)\s+or less/) || [])[1];
    lines.push("Search:");
    lines.push(`  Top ${look}`);
    lines.push(`  Reveal up_to ${add}`);
    if (type) lines.push(`  Where type includes "${type}"`);
    if (cost) lines.push(`  Where cost <= ${cost}`);
    lines.push(lower.includes("play up to") ? "  Add revealed to character_field" : "  Add revealed to hand");
    if (lower.includes("gains") && lower.includes("rush")) lines.push("  If played character gains Rush");
    lines.push("  Send rest to bottom_deck");
  }

  if (lower.includes("play up to 1") && lower.includes("from your hand")) {
    const name = (text.match(/\[([^\]]+)\]/) || [])[1] || "Card Name";
    const restDon = (lower.match(/rest\s+(\d+)\s+don/) || [])[1] || 1;
    lines.push("Play:");
    lines.push(`  "${name}" from hand`);
    lines.push(`  Rest ${restDon} DON`);
  }

  if (lower.includes("activate up to 1") && lower.includes("event")) {
    const type = (text.match(/[{\[]([^}\]]+)[}\]]/) || [])[1] || "Hamon";
    lines.push("Use Event:");
    lines.push(`  Type "${type}" from hand`);
    if (lower.includes("draw")) lines.push("  Then draw");
  }

  if (lower.includes("trash") && lower.includes("set this card") && lower.includes("active")) {
    const name = (text.match(/\[([^\]]+)\]/) || [])[1] || "Card Name";
    lines.push("Trash Named:");
    lines.push(`  "${name}"`);
    lines.push("Ready Self:");
  } else if (lower.includes("trash this character") || lower.includes("trash this card")) {
    lines.push("Trash Self:");
  }

  if (lower.includes("draw 1") && !lines.some(line => line.includes("then_draw")) && !lines.includes("Search:")) {
    lines.push("Draw:");
    lines.push("  1");
  }

  if (lines.length === 1) {
    lines.push("  # I need more specific text. Try saying: draw 1, search_top 5, attach rested DON, or set active DON.");
  }

  return lines.join("\n");
}


function effectsToCardScript(card) {
  if (card.effectScript) return card.effectScript;
  const text = String(card.effects || "");
  return text
    ? `on_play:\n  # Existing text-only effect:\n  # ${text.replace(/\n/g, "\n  # ")}`
    : "";
}


// ── Alt-art rows in the card creator ─────────────────────
// Each "Add alt art" click appends a row (URL box + file picker + remove). An
// EXISTING alt art (when editing) is added as a row that already holds its image
// and shows a thumbnail, so it's kept unless the row is removed.
function makeAltArtRow(existingImage = "") {
  const row = document.createElement("div");
  row.className = "alt-art-row";
  row._existingImage = existingImage || "";
  row.innerHTML = `
    <div class="alt-art-thumb"${existingImage ? "" : " hidden"}>${existingImage ? `<img src="${escapeAttr(existingImage)}" alt="">` : ""}</div>
    <div class="alt-art-fields">
      <input type="url" class="alt-art-url" placeholder="Alt art image URL">
      <input type="file" class="alt-art-file" accept="image/png,image/jpeg,image/webp">
    </div>
    <button type="button" class="alt-art-remove" title="Remove this alt art">✕</button>
  `;
  row.querySelector(".alt-art-remove").addEventListener("click", () => row.remove());
  return row;
}

function addAltArtRow(existingImage = "") {
  if (!el.creationAltArtList) return;
  el.creationAltArtList.appendChild(makeAltArtRow(existingImage));
}

function clearAltArtRows() {
  if (el.creationAltArtList) el.creationAltArtList.innerHTML = "";
}

// Resolve every alt-art row to a final image (uploaded file > pasted URL >
// existing image), compressed and deduped, dropping empty rows.
async function collectAltArtSources() {
  const rows = el.creationAltArtList
    ? [...el.creationAltArtList.querySelectorAll(".alt-art-row")]
    : [];
  const arts = [];
  for (const row of rows) {
    const file = row.querySelector(".alt-art-file")?.files?.[0];
    const url = (row.querySelector(".alt-art-url")?.value || "").trim();
    let img = "";
    if (file) img = await compressImageDataUrl(await readFileAsDataUrl(file));
    else if (url) {
      const stored = await fetchRemoteImageAsDataUrl(url);
      if (!stored && isExpiringImageUrl(url)) {
        // Skip it rather than save an alt art that will go blank.
        toast("An alt-art link expires within a day and couldn't be copied — it was skipped. Upload the image file instead.");
        continue;
      }
      img = await compressImageDataUrl(stored || url);
    }
    else if (row._existingImage) img = row._existingImage;
    if (img) arts.push(img);
  }
  return [...new Set(arts.filter(Boolean))];
}

// The card creator's Attribute field is now a multi-select checkbox group (a
// character can have more than one, e.g. Slash + Special — plus the "???"
// unknown attribute). Stored comma-separated to match the importer's format.
function getCreationAttributes() {
  const host = el.creationAttribute;
  if (!host) return "";
  return [...host.querySelectorAll('input[type="checkbox"]:checked')]
    .map(cb => cb.value).join(", ");
}
function setCreationAttributes(value) {
  const host = el.creationAttribute;
  if (!host) return;
  const wanted = new Set(
    String(value || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean)
  );
  host.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.checked = wanted.has(cb.value.trim().toLowerCase());
  });
}

// ── Card creator: layout, attribute badges, type tags, drafts ───────────────
// The creator is split into Basic Info / Details / Effects, with a Preview that sits
// beside the form on wide screens (and becomes a 4th tab on narrow ones).
//
// Fields that don't apply to the chosen card type are hidden - but only while they
// are EMPTY. A field that already holds a value (e.g. when editing an older card)
// always stays visible, so nothing is ever hidden together with its data.

// The attribute badges as printed on the cards: a coloured dome with the kanji, and
// the English word curved along the bottom. "???" is the plain dark "?" badge.
const ATTRIBUTE_BADGES = {
  strike:  { label: "Strike",  kanji: "打", color: "#c79a2a" },
  slash:   { label: "Slash",   kanji: "斬", color: "#3a8dc4" },
  ranged:  { label: "Ranged",  kanji: "射", color: "#c93b3f" },
  special: { label: "Special", kanji: "特", color: "#6b3a8c" },
  wisdom:  { label: "Wisdom",  kanji: "知", color: "#2f9a40" }
};
let attributeIconSeq = 0;

function attributeIconSvg(name) {
  const badge = ATTRIBUTE_BADGES[String(name || "").trim().toLowerCase()];
  if (!badge) {
    return `<svg class="attr-icon" viewBox="0 0 100 96" aria-hidden="true">
      <circle cx="50" cy="48" r="43" fill="#14161a" stroke="#9aa0aa" stroke-width="6"/>
      <circle cx="50" cy="48" r="38" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="2"/>
      <text x="50" y="68" text-anchor="middle" font-size="58" font-weight="900" fill="#fff" font-family="Arial, Helvetica, sans-serif">?</text>
    </svg>`;
  }
  const arc = `attr-arc-${++attributeIconSeq}`;
  const shapes = `<path d="M30 46H70Q89 56 95 71Q50 108 5 71Q11 56 30 46Z"/><circle cx="50" cy="33" r="29"/>`;
  return `<svg class="attr-icon" viewBox="0 0 100 96" aria-hidden="true">
    <g fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round">${shapes}</g>
    <g fill="${badge.color}">${shapes}</g>
    <text x="50" y="45" text-anchor="middle" font-size="34" font-weight="900" fill="#fff" font-family="'Yu Gothic','Hiragino Sans','Noto Sans CJK JP','Meiryo','MS Gothic',sans-serif">${badge.kanji}</text>
    <path id="${arc}" d="M13 69Q50 97 87 69" fill="none"/>
    <text font-size="11.5" font-weight="900" fill="#fff" letter-spacing=".4" font-family="Arial, Helvetica, sans-serif"><textPath href="#${arc}" startOffset="50%" text-anchor="middle">${badge.label.toUpperCase()}</textPath></text>
  </svg>`;
}

function buildCreationAttributeChips() {
  const host = el.creationAttribute;
  if (!host) return;
  host.innerHTML = ["Strike", "Slash", "Ranged", "Special", "Wisdom", "???"].map(name =>
    `<label class="attr-chip" title="${name}"><input type="checkbox" value="${name}">${attributeIconSvg(name)}<span>${name}</span></label>`
  ).join("");
}

const CREATION_APPLICABLE_FIELDS = {
  leader:    ["power", "attribute", "types"],
  character: ["power", "counter", "attribute", "types", "keywords", "copies"],
  event:     ["types", "copies"],
  stage:     ["types", "copies"],
  token:     ["power", "counter", "attribute", "types", "keywords"]
};
const CREATION_CONDITIONAL_FIELDS = new Set(["power", "counter", "attribute", "types", "keywords", "copies"]);
const CREATION_CATEGORY_LABELS = { leader: "Leader", character: "Character", event: "Event", stage: "Stage", token: "Token" };
const CREATION_COLOR_HEX = {
  red: "#d94c4c", green: "#35d07f", blue: "#3b8eea", purple: "#8b65df", black: "#2b2e35", yellow: "#e6c84a"
};

function creationFieldHasValue(field) {
  switch (field) {
    case "power": return Boolean(el.creationPower && el.creationPower.value.trim() !== "");
    case "counter": return Boolean(el.creationCounter && el.creationCounter.value !== "");
    case "attribute": return getCreationAttributes() !== "";
    case "types": return creationTypeList().length > 0;
    case "keywords": return Boolean(el.creationKeywords && el.creationKeywords.value !== "");
    case "copies": return Boolean(el.creationCopyLimit && el.creationCopyLimit.value !== String(DEFAULT_COPY_LIMIT));
    default: return false;
  }
}

function creationFieldVisible(field, category) {
  if (!CREATION_CONDITIONAL_FIELDS.has(field) || !category) return true;
  return (CREATION_APPLICABLE_FIELDS[category] || []).includes(field) || creationFieldHasValue(field);
}

// ── Types as tags ───────────────────────────────────────
function creationTypeList() {
  return String(el.creationTypes ? el.creationTypes.value : "")
    .split(/[\/,]/).map(part => part.trim()).filter(Boolean);
}

function renderCreationTypeTags() {
  if (!el.creationTypeTags) return;
  el.creationTypeTags.innerHTML = creationTypeList().map(type =>
    `<span class="cc-tag">${escapeHtml(type)}<button type="button" class="cc-tag-x" data-remove-type="${escapeAttr(type)}" aria-label="Remove ${escapeAttr(type)}">×</button></span>`
  ).join("");
}

function setCreationTypeList(list) {
  const unique = [];
  list.forEach(type => {
    if (type && !unique.some(other => other.toLowerCase() === type.toLowerCase())) unique.push(type);
  });
  if (el.creationTypes) el.creationTypes.value = unique.join("/");
  renderCreationTypeTags();
}

function commitCreationTypeInput() {
  const input = el.creationTypeInput;
  if (!input) return;
  const parts = input.value.split(/[\/,]/).map(part => part.trim()).filter(Boolean);
  input.value = "";
  if (!parts.length) return;
  setCreationTypeList([...creationTypeList(), ...parts]);
  onCreationFieldChanged();
}

// Offer the types other cards already use, so spellings stay consistent.
function refreshCreationTypeSuggestions() {
  if (!el.creationTypeList) return;
  const seen = new Map();
  (state.cards || []).forEach(card => {
    String(card && card.type || "").split(/[\/,]/).forEach(part => {
      const type = part.trim();
      if (type && !seen.has(type.toLowerCase())) seen.set(type.toLowerCase(), type);
    });
  });
  el.creationTypeList.innerHTML = [...seen.values()].sort((a, b) => a.localeCompare(b)).slice(0, 500)
    .map(type => `<option value="${escapeAttr(type)}"></option>`).join("");
}

// ── Syncing the screen with the form ────────────────────
function creationHasImage() {
  return Boolean(
    (el.creationImageUrl && el.creationImageUrl.value.trim())
    || (el.creationImage && el.creationImage.files && el.creationImage.files[0])
    || state.creationImageData
  );
}

function creationBasicComplete() {
  return Boolean(
    creationHasImage()
    && el.creationName.value.trim()
    && el.creationCardNumber.value.trim()
    && el.creationCategory.value
    && csvValues(el.creationColors.value).length
    && el.creationCost.value !== ""
  );
}

function renderCreationSummary() {
  const host = el.creationSummary;
  if (!host) return;
  const category = el.creationCategory.value;
  const visible = field => creationFieldVisible(field, category);
  const name = el.creationName.value.trim();
  const number = el.creationCardNumber.value.trim();
  const colors = csvValues(el.creationColors.value).map(color => color.toLowerCase());
  const pills = [];

  if (category) pills.push(`<span class="cc-pill cc-pill-strong">${escapeHtml(CREATION_CATEGORY_LABELS[category] || category)}</span>`);
  if (colors.length) {
    const label = colors.length > 2 ? "Rainbow" : colors.map(c => c.charAt(0).toUpperCase() + c.slice(1)).join(" / ");
    pills.push(`<span class="cc-pill">${colors.map(c => `<i class="cc-dot" style="background:${CREATION_COLOR_HEX[c] || "#888"}"></i>`).join("")}${escapeHtml(label)}</span>`);
  }
  if (el.creationCost.value !== "") pills.push(`<span class="cc-pill">${category === "leader" ? "Life" : "Cost"} <b>${escapeHtml(el.creationCost.value)}</b></span>`);
  if (visible("power") && el.creationPower.value.trim() !== "") pills.push(`<span class="cc-pill">Power <b>${Number(el.creationPower.value).toLocaleString()}</b></span>`);
  if (visible("counter") && el.creationCounter.value !== "") pills.push(`<span class="cc-pill">Counter <b>${el.creationCounter.value === "0" ? "0" : `+${escapeHtml(el.creationCounter.value)}`}</b></span>`);
  if (el.creationRarity.value) pills.push(`<span class="cc-pill">Rarity <b>${escapeHtml(el.creationRarity.value)}</b></span>`);
  if (visible("copies") && el.creationCopyLimit.value !== String(DEFAULT_COPY_LIMIT)) {
    pills.push(`<span class="cc-pill">Max <b>${el.creationCopyLimit.value === "0" ? "∞" : escapeHtml(el.creationCopyLimit.value)}</b></span>`);
  }
  if (visible("keywords") && el.creationKeywords.value) pills.push(`<span class="cc-pill">${escapeHtml(csvValues(el.creationKeywords.value).join(" / "))}</span>`);
  if (visible("attribute")) {
    getCreationAttributes().split(",").map(a => a.trim()).filter(Boolean).forEach(attr => {
      pills.push(`<span class="cc-pill cc-pill-attr">${attributeIconSvg(attr)}${escapeHtml(attr)}</span>`);
    });
  }
  creationTypeList().forEach(type => pills.push(`<span class="cc-pill cc-pill-type">${escapeHtml(type)}</span>`));

  const effect = (el.creationEffectText ? el.creationEffectText.value.trim() : "");
  host.innerHTML = `
    <div class="cc-summary-head"><strong>${escapeHtml(name || "Untitled card")}</strong><span>${escapeHtml(number)}</span></div>
    <div class="cc-pills">${pills.join("") || `<span class="cc-summary-empty">Fill in the form and it shows up here.</span>`}</div>
    ${effect ? `<p class="cc-summary-effect">${escapeHtml(effect.length > 220 ? `${effect.slice(0, 217)}…` : effect)}</p>` : ""}`;
}

function syncCreationUi() {
  const panel = el.cardCreationPanel;
  if (!panel || !el.creationCategory) return;
  const category = el.creationCategory.value;

  if (el.creationCategorySeg) {
    el.creationCategorySeg.querySelectorAll("[data-category]").forEach(button => {
      const on = button.dataset.category === category;
      button.classList.toggle("active", on);
      button.setAttribute("aria-checked", on ? "true" : "false");
    });
  }

  panel.querySelectorAll("[data-field]").forEach(box => {
    box.hidden = !creationFieldVisible(box.dataset.field, category);
  });

  if (el.creationCostLabel) el.creationCostLabel.textContent = category === "leader" ? "Life" : "Cost";
  const placeholderOption = el.creationCost && el.creationCost.querySelector("option[value='']");
  if (placeholderOption) placeholderOption.textContent = category === "leader" ? "Choose life…" : "Choose cost…";
  if (el.creationDetailsHint) {
    el.creationDetailsHint.textContent = category ? `— showing what a ${CREATION_CATEGORY_LABELS[category] || category} uses` : "";
  }

  renderCreationTypeTags();

  const editing = Boolean(state.editingCardId);
  if (el.creationTitle) el.creationTitle.textContent = editing ? "Edit Card" : "Card Importer";
  if (el.creationSubtitle) {
    el.creationSubtitle.textContent = editing
      ? `Editing “${el.creationName.value.trim() || state.editingCardId}” — changes only apply when you save.`
      : "Fill in the basics, then add details and effects.";
  }
  if (el.creationSaveBtn) el.creationSaveBtn.textContent = editing ? "Save Changes" : "Save Card";
  if (el.creationBasicDone) el.creationBasicDone.hidden = !creationBasicComplete();

  renderCreationSummary();
}

function showCreationTab(name) {
  const panel = el.cardCreationPanel;
  if (!panel) return;
  const wide = window.matchMedia("(min-width: 1100px)").matches;
  let tab = ["basic", "details", "effects", "preview"].includes(name) ? name : "basic";
  if (wide && tab === "preview") tab = "basic";     // the preview is already beside the form
  panel.dataset.tab = tab;
  if (el.creationTabs) {
    el.creationTabs.querySelectorAll("[data-cc-tab]").forEach(button => {
      const on = button.dataset.ccTab === tab;
      button.classList.toggle("active", on);
      button.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
  const body = panel.querySelector(".cc-body");
  if (body) body.scrollTop = 0;
}

// ── Drafts: an unfinished NEW card is kept until it's saved or discarded ─
const CREATION_DRAFT_KEY = "custom-cards-creator-draft-v1";
let creationDraftTimer = null;

function creationDraftSnapshot() {
  const imageUrl = el.creationImageUrl ? el.creationImageUrl.value.trim() : "";
  return {
    imageUrl: /^data:/i.test(imageUrl) ? "" : imageUrl,
    hadUpload: Boolean(el.creationImage && el.creationImage.files && el.creationImage.files[0]),
    number: el.creationCardNumber.value.trim(),
    name: el.creationName.value.trim(),
    category: el.creationCategory.value,
    collection: el.creationCollection ? el.creationCollection.value : "",
    colors: el.creationColors.value,
    cost: el.creationCost.value,
    power: el.creationPower.value,
    counter: el.creationCounter.value,
    attribute: getCreationAttributes(),
    types: el.creationTypes.value,
    rarity: el.creationRarity.value,
    copyLimit: el.creationCopyLimit ? el.creationCopyLimit.value : "",
    keywords: el.creationKeywords.value,
    effect: el.creationEffectText ? el.creationEffectText.value : "",
    altArts: el.creationAltArtList
      ? [...el.creationAltArtList.querySelectorAll(".alt-art-url")].map(input => input.value.trim()).filter(Boolean)
      : []
  };
}

// The auto-filled number and the default collection/copies don't count as "work".
function isMeaningfulCreationDraft(draft) {
  return Boolean(draft && (
    draft.imageUrl || draft.hadUpload || draft.name || draft.category || draft.colors || draft.cost !== ""
    || draft.power || draft.counter || draft.attribute || draft.types || draft.rarity || draft.keywords
    || String(draft.effect || "").trim() || (draft.altArts && draft.altArts.length)
  ));
}

function readCreationDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(CREATION_DRAFT_KEY) || "null");
    return isMeaningfulCreationDraft(draft) ? draft : null;
  } catch { return null; }
}

function clearCreationDraft() {
  clearTimeout(creationDraftTimer);
  try { localStorage.removeItem(CREATION_DRAFT_KEY); } catch { /* storage unavailable */ }
  if (el.creationDraftBanner) el.creationDraftBanner.hidden = true;
}

function saveCreationDraftNow() {
  if (state.editingCardId || !el.cardCreationPanel || el.cardCreationPanel.hidden) return;
  try {
    const draft = creationDraftSnapshot();
    if (!isMeaningfulCreationDraft(draft)) { localStorage.removeItem(CREATION_DRAFT_KEY); return; }
    draft.savedAt = Date.now();
    localStorage.setItem(CREATION_DRAFT_KEY, JSON.stringify(draft));
    if (el.creationStatus && /^(Ready|Draft saved)/.test(el.creationStatus.textContent)) {
      el.creationStatus.textContent = "Draft saved automatically";
    }
  } catch { /* storage full or unavailable - the draft just isn't kept */ }
}

function scheduleCreationDraftSave() {
  if (state.editingCardId) return;
  clearTimeout(creationDraftTimer);
  creationDraftTimer = setTimeout(saveCreationDraftNow, 700);
}

function onCreationFieldChanged() {
  syncCreationUi();
  scheduleCreationDraftSave();
}

function creationTimeAgo(ms) {
  const minutes = Math.max(0, Math.round((Date.now() - Number(ms || 0)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}

function updateCreationDraftBanner() {
  const banner = el.creationDraftBanner;
  if (!banner) return;
  const draft = readCreationDraft();
  if (!draft || state.editingCardId || isMeaningfulCreationDraft(creationDraftSnapshot())) {
    banner.hidden = true;
    return;
  }
  if (el.creationDraftText) {
    el.creationDraftText.textContent = `📝 You have an unfinished card${draft.name ? `: “${draft.name}”` : ""} (saved ${creationTimeAgo(draft.savedAt)}).${draft.hadUpload ? " Its uploaded image wasn't kept — add it again." : ""} Continue editing it?`;
  }
  banner.hidden = false;
}

function restoreCreationDraft() {
  const draft = readCreationDraft();
  if (!draft) { updateCreationDraftBanner(); return; }
  clearCreationForm(true);

  // Keep the draft's card number only if nothing has taken it since (saving would
  // otherwise overwrite that card).
  if (draft.number) {
    const collection = normalizeCollectionSlug(draft.collection || COLLECTION_DEFAULT);
    const taken = (state.cards || []).some(card =>
      String(card.cardNumber || card.id || "").toLowerCase() === draft.number.toLowerCase()
      && normalizeCollectionSlug(card.collection || COLLECTION_DEFAULT) === collection);
    if (!taken) el.creationCardNumber.value = draft.number;
  }
  el.creationName.value = draft.name || "";
  if (draft.collection && el.creationCollection) el.creationCollection.value = draft.collection;
  setSelectValueWithFallback(el.creationCategory, draft.category || "");
  setSelectValueWithFallback(el.creationColors, draft.colors || "");
  setSelectValueWithFallback(el.creationCost, draft.cost || "");
  el.creationPower.value = draft.power || "";
  setSelectValueWithFallback(el.creationCounter, draft.counter || "");
  setCreationAttributes(draft.attribute || "");
  el.creationTypes.value = draft.types || "";
  setSelectValueWithFallback(el.creationRarity, draft.rarity || "");
  if (el.creationCopyLimit && draft.copyLimit !== "" && draft.copyLimit != null) el.creationCopyLimit.value = String(draft.copyLimit);
  setSelectValueWithFallback(el.creationKeywords, draft.keywords || "");
  if (el.creationEffectText) el.creationEffectText.value = draft.effect || "";
  clearAltArtRows();
  (draft.altArts || []).forEach(url => {
    addAltArtRow();
    const rows = el.creationAltArtList.querySelectorAll(".alt-art-row");
    const input = rows[rows.length - 1] && rows[rows.length - 1].querySelector(".alt-art-url");
    if (input) input.value = url;
  });
  if (draft.imageUrl && el.creationImageUrl) {
    el.creationImageUrl.value = draft.imageUrl;
    previewCreationImageUrl({ scan: false });
  }
  if (el.creationDraftBanner) el.creationDraftBanner.hidden = true;
  syncCreationUi();
  if (el.creationStatus) el.creationStatus.textContent = "Draft restored";
}

// ── Opening / closing the creator ───────────────────────
function onCreationPanelOpened() {
  initializeCardCreation();
  preselectCreationCollection();
  refreshCreationTypeSuggestions();
  syncCreationUi();
  showCreationTab(el.cardCreationPanel ? el.cardCreationPanel.dataset.tab : "basic");
  updateCreationDraftBanner();
}

function closeCardCreationPanel({ reset = false } = {}) {
  if (reset) clearCreationForm(true);
  if (el.cardCreationPanel) el.cardCreationPanel.hidden = true;
  // Panel closed but still in the Deck Builder view - restore its tab highlight.
  el.navTabs.forEach(tab => tab.classList.toggle("active", tab.dataset.view === "builder"));
}

function cancelCardCreation() {
  const working = isMeaningfulCreationDraft(creationDraftSnapshot());
  if (working && !window.confirm(state.editingCardId
    ? "Discard your changes to this card?"
    : "Discard this card? What you've filled in so far will be lost.")) return;
  clearCreationDraft();
  closeCardCreationPanel({ reset: true });
}

function confirmClearCreationForm() {
  if (isMeaningfulCreationDraft(creationDraftSnapshot())
    && !window.confirm("Clear the whole form? Everything you've entered will be lost.")) return;
  clearCreationDraft();
  clearCreationForm(true);
}

function bindCreationUi() {
  buildCreationAttributeChips();
  renderCreationTypeTags();

  el.creationTabs?.addEventListener("click", event => {
    const button = event.target.closest("[data-cc-tab]");
    if (button) showCreationTab(button.dataset.ccTab);
  });
  window.matchMedia("(min-width: 1100px)").addEventListener("change", () => {
    if (el.cardCreationPanel) showCreationTab(el.cardCreationPanel.dataset.tab);
  });

  // Card type buttons drive the real <select> (which the scanner and editor also set).
  el.creationCategorySeg?.addEventListener("click", event => {
    const button = event.target.closest("[data-category]");
    if (!button || !el.creationCategory) return;
    el.creationCategory.value = button.dataset.category;
    el.creationCategory.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // Any edit anywhere in the creator refreshes the screen and the auto-saved draft.
  ["input", "change"].forEach(type => {
    el.cardCreationPanel?.addEventListener(type, event => {
      if (event.target === el.creationTypeInput) return;   // a half-typed type isn't a field yet
      onCreationFieldChanged();
    });
  });

  // Types
  el.creationTypeInput?.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();      // Enter must not submit the whole card
      commitCreationTypeInput();
    } else if (event.key === "Backspace" && !el.creationTypeInput.value) {
      const list = creationTypeList();
      if (list.length) { list.pop(); setCreationTypeList(list); onCreationFieldChanged(); }
    }
  });
  el.creationTypeInput?.addEventListener("input", event => {
    if (/[\/,]$/.test(el.creationTypeInput.value) || event.inputType === "insertReplacementText") commitCreationTypeInput();
  });
  el.creationTypeInput?.addEventListener("blur", commitCreationTypeInput);
  el.creationTypeTags?.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-type]");
    if (!button) return;
    setCreationTypeList(creationTypeList().filter(type => type !== button.dataset.removeType));
    onCreationFieldChanged();
  });
  el.creationTypeBox?.addEventListener("click", event => {
    if (event.target === el.creationTypeBox) el.creationTypeInput?.focus();
  });

  // Quick "add an effect line" buttons.
  el.creationQuickEffects?.addEventListener("click", event => {
    const button = event.target.closest("[data-effect-line]");
    const area = el.creationEffectText;
    if (!button || !area) return;
    const needsBreak = area.value && !area.value.endsWith("\n");
    area.value += (needsBreak ? "\n" : "") + button.dataset.effectLine;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    onCreationFieldChanged();
  });

  // Live preview while a link is being pasted/typed (scanning waits for "change").
  let linkPreviewTimer = null;
  el.creationImageUrl?.addEventListener("input", () => {
    clearTimeout(linkPreviewTimer);
    linkPreviewTimer = setTimeout(() => {
      if (el.creationImageUrl.value.trim()) previewCreationImageUrl({ scan: false });
    }, 450);
  });

  el.closeCardCreation?.addEventListener("click", () => closeCardCreationPanel({ reset: Boolean(state.editingCardId) }));
  el.creationCancel?.addEventListener("click", cancelCardCreation);
  el.clearCreationForm?.addEventListener("click", confirmClearCreationForm);
  el.creationDraftContinue?.addEventListener("click", restoreCreationDraft);
  el.creationDraftDiscard?.addEventListener("click", clearCreationDraft);

  syncCreationUi();
}

function creationCardFromForm(imageDataUrl, altArts = []) {
  const cardNumber = el.creationCardNumber.value.trim() || nextImportedCardNumber();
  const category = normalizeCategory(el.creationCategory.value);
  const colors = csvValues(el.creationColors.value).map(color => color.toLowerCase());
  const keywords = csvValues(el.creationKeywords.value);
  const costOrLife = el.creationCost.value === "" ? "" : Number(el.creationCost.value);
  const effectText = el.creationEffectText?.value.trim() || "";

  return {
    id: cardNumber,
    cardNumber,
    name: el.creationName.value.trim(),
    category,
    cardType: category,
    type: el.creationTypes.value.trim(),
    color: colors.join(","),
    colors,
    cost: category === "leader" ? "" : costOrLife,
    life: category === "leader" ? costOrLife : "",
    power: el.creationPower.value === "" ? "" : Number(el.creationPower.value),
    counter: el.creationCounter.value === "" ? "" : Number(el.creationCounter.value),
    attribute: getCreationAttributes(),
    rarity: el.creationRarity.value.trim(),
    // How many copies of this card a deck may hold. 0 means unlimited; absent
    // on older cards, which fall back to the standard 4 (see cardCopyLimit).
    copyLimit: el.creationCopyLimit ? Number(el.creationCopyLimit.value) : DEFAULT_COPY_LIMIT,
    keywords,
    effect: effectText,
    image: imageDataUrl,
    altArts: Array.isArray(altArts) ? altArts.filter(Boolean) : (altArts ? [altArts] : []),
    // Which collection to file this card under. Defaults to the collection the
    // browser is currently showing, then to Goldrush717's Bleach.
    collection: normalizeCollectionSlug(
      el.creationCollection?.value || state.activeCollection || COLLECTION_DEFAULT
    ),
    imported: true,
    importedAt: new Date().toISOString(),
    // The account that owns this card. Only the owner may edit it later. New
    // cards get the current account's uid; empty means "unowned" (editable by
    // anyone), which is how every card from before the accounts update stays.
    ownerUid: (window.ccAccount && window.ccAccount.uid()) || ""
  };
}

// Carry a card's identity across an edit: the same id while its number is the
// same, and a note of the old id when the number (and so the id) changes.
function keepCardIdentity(card, prior) {
  const former = new Set((prior.formerIds || []).map(String));
  if (prior.untapId) card.untapId = prior.untapId;
  if (prior.id && String(card.cardNumber) === String(prior.cardNumber)) card.id = prior.id;
  else if (prior.id && prior.id !== card.id) former.add(String(prior.id));
  former.delete(String(card.id));
  if (former.size) card.formerIds = [...former].slice(-8);
}

// Details the card form doesn't show. Saving used to rebuild the card from the
// form alone, so editing an imported card - even just to swap its picture -
// silently dropped its trigger text, DON!! effect, artist and the rest.
const KEPT_ON_EDIT = ["trigger", "donEffect", "artist", "creator", "setName", "printType", "setCodeHint", "importSource", "donCard", "omniLeader", "addedAt"];
// Automation written for the card's effect: still right only if the text is.
const KEPT_WITH_SAME_TEXT = ["effects", "customEffectV2", "effectBlocks", "effectScript", "script", "needsCoding", "effectStatus"];
function keepUnshownFields(card, stored, priorText) {
  if (!stored) return;
  const has = (value) => value !== undefined && value !== null && value !== "" && value !== false
    && !(Array.isArray(value) && !value.length);
  KEPT_ON_EDIT.forEach(field => { if (!has(card[field]) && has(stored[field])) card[field] = stored[field]; });
  if (String(card.effect || "").trim() === String(priorText || "").trim()) {
    KEPT_WITH_SAME_TEXT.forEach(field => {
      // `effects` only when it is the stored LIST (the pool copy holds plain text there).
      if (field === "effects" && !Array.isArray(stored.effects)) return;
      if (!has(card[field]) && has(stored[field])) card[field] = stored[field];
    });
  }
  // It was added when it first arrived, not when it was last touched.
  if (has(stored.importedAt)) card.importedAt = stored.importedAt;
  card.lastEditedAt = new Date().toISOString();
}

let creationSaving = false;

function setCreationSaving(saving) {
  creationSaving = saving;
  [el.creationSaveBtn, el.creationSaveAnother].forEach(button => { if (button) button.disabled = saving; });
  if (saving && el.creationStatus) el.creationStatus.textContent = "Saving…";
}

async function saveCreatedCard(event) {
  event.preventDefault();
  if (creationSaving) return;
  // "Save Card" saves and closes the creator; "Save & Create Another" saves and
  // starts a fresh card.
  const mode = event.submitter && event.submitter.dataset && event.submitter.dataset.saveMode === "another" ? "another" : "close";
  setCreationSaving(true);
  try {
    await saveCreatedCardInner(mode);
  } finally {
    setCreationSaving(false);
    if (el.creationStatus && el.creationStatus.textContent === "Saving…") {
      el.creationStatus.textContent = state.editingCardId ? `Editing ${el.creationName.value.trim()}` : "Ready";
    }
  }
}

async function saveCreatedCardInner(mode) {
  // Adding/altering a card publishes to the shared library, so it needs an
  // account. Guests are prompted to sign in instead.
  if (!window.ccAccount || !window.ccAccount.requireAccount("You need an account to create or edit cards.")) {
    return;
  }

  // Everything required lives on the Basic Info tab: jump there and point at the gap.
  const missing = (message, field) => {
    toast(message);
    showCreationTab("basic");
    const target = field === "category" ? el.creationCategorySeg && el.creationCategorySeg.querySelector("button") : field;
    if (target && target.focus) target.focus();
  };

  const file = el.creationImage.files?.[0];
  const imageUrl = el.creationImageUrl?.value.trim() || "";

  if (!imageUrl && !file && !state.creationImageData) {
    return missing("Provide an image URL or upload a card image first", el.creationImageUrl);
  }

  if (!el.creationName.value.trim()) {
    return missing("Name is required", el.creationName);
  }

  if (el.creationCollection && !el.creationCollection.value) {
    return missing("Choose a collection for this card - one you own, edit, or that nobody owns", el.creationCollection);
  }

  // Set / card number is required.
  if (!el.creationCardNumber.value.trim()) {
    return missing("Set / card number is required (e.g. JJBA-001)", el.creationCardNumber);
  }

  // Card type must be chosen (the picker starts with nothing selected).
  if (!el.creationCategory.value) {
    return missing("Choose a card type", "category");
  }

  // A colour is required (there's no "colorless" any more) - a card with no
  // colour would be hidden the moment a leader is picked.
  if (!csvValues(el.creationColors.value).length) {
    return missing("Choose a color for the card", el.creationColors);
  }

  // Cost (or Life, for leaders) must be chosen.
  if (el.creationCost.value === "") {
    return missing(el.creationCategory.value === "leader" ? "Choose a life value" : "Choose a cost", el.creationCost);
  }

  // Discord attachment links (media.discordapp.net / cdn.discordapp.com) carry a
  // signed expiry token and STOP WORKING after a day or two, which silently blanks
  // the card later. Warn and require the image be uploaded instead so it's stored
  // permanently. (This is what happened to the "Pig's Deltarune" cards.)
  if (imageUrl && /(?:media|cdn)\.discordapp\.(?:net|com)/i.test(imageUrl) && !file) {
    toast("Discord image links expire — upload the image file instead so it stays.");
    return;
  }

  // Prefer an uploaded file (permanent). For a pasted URL, try to store a
  // permanent copy now (via the image proxy) so it can't expire later; if that
  // can't be reached, fall back to keeping the link.
  let imageSource;
  if (imageUrl) {
    const stored = await fetchRemoteImageAsDataUrl(imageUrl);
    // A link that expires on its own (Ultimate TCG Card Maker, Discord, signed
    // cloud URLs) must not be saved as the card's only picture - it would go blank.
    if (!stored && isExpiringImageUrl(imageUrl)) {
      toast("That image link expires within a day and a permanent copy couldn't be made — upload the image file instead so it stays.");
      return;
    }
    imageSource = stored || imageUrl;
  } else if (file) {
    imageSource = await compressImageDataUrl(await readFileAsDataUrl(file));
  } else {
    imageSource = state.creationImageData;
  }

  // Alt arts: whatever the "Add alt art" rows resolve to (uploaded files, pasted
  // URLs, or kept-existing images). Rows the user removed are simply gone, so no
  // separate "remove alt art" control is needed any more.
  const altArts = await collectAltArtSources();

  // Compress just this card's artwork, then publish only this card - no need to
  // load, diff and re-upload the entire library to add one entry.
  const [card] = await compressImportedCardImages([creationCardFromForm(imageSource, altArts)]);

  // Card ownership: a brand-new card is stamped with the creator's account uid
  // (done in creationCardFromForm). When EDITING, preserve whatever the original
  // had — so a card made before this update (no ownerUid) stays editable by
  // anyone, and one you own stays yours rather than being re-stamped.
  if (state.editingCardId) {
    const prior = getCard(state.editingCardId);
    card.ownerUid = (prior && prior.ownerUid) ? prior.ownerUid : "";
    // Decks store card ids, so an edit must never change one. The form builds the
    // card with id = its number, but a card imported from Untap long ago has the
    // Untap uuid as its id: re-saving it (just to swap the picture, say) gave it a
    // new id and every deck using it said "N cards not found".
    if (prior) keepCardIdentity(card, prior);
    if (prior) {
      // The stored card, not the trimmed copy in the pool (1 KB read at most).
      let stored = null;
      try {
        const library = await getCardLibrary();
        stored = prior.__storageKey && library && library.getCachedCard ? await library.getCachedCard(prior.__storageKey) : null;
      } catch (_) { stored = null; }
      keepUnshownFields(card, stored || prior, prior.effect || prior.effects || "");
    }
  }

  if (!await publishSingleCard(card)) return;

  // Editing a card so its IDENTITY moves - a new number OR a new collection -
  // used to leave the original behind as a duplicate: the old entry was filtered
  // out of the list above, but the sync deliberately never deletes by omission
  // (that behaviour once wiped the whole library). Remove the old entry
  // explicitly. Identity is now number+collection, so a card moved to another
  // collection (its number unchanged) must clear its old-collection entry too.
  // Deleting by the old card object uses its exact stored key, which correctly
  // targets a legacy number-only entry as well as a new compound one.
  const previousKey = state.editingCardId;
  const previousCard = previousKey ? getCard(previousKey) : null;
  const previousStorageKey = previousCard
    ? (previousCard.__storageKey || projectCardKey(previousCard))
    : String(previousKey || "").trim();
  const newStorageKey = projectCardKey(card);
  if (previousStorageKey && previousStorageKey !== newStorageKey) {
    const library = await getCardLibrary();
    try {
      if (library) await library.deleteSharedCard(previousCard || previousStorageKey);
    } catch (error) {
      console.warn("Could not remove the pre-edit card:", error);
    }
    // The card moved to a new storage key. Its id usually did NOT change (an old
    // number-only key becoming number+collection), so the deck being built keeps
    // it; when the id did change, carry the copies over to the new id.
    if (previousKey && previousKey !== card.id) {
      if (state.deck[previousKey]) {
        state.deck[card.id] = (state.deck[card.id] || 0) + state.deck[previousKey];
        delete state.deck[previousKey];
      }
      if (state.leaderId === previousKey) state.leaderId = card.id;
      if (state.leaderId2 === previousKey) state.leaderId2 = card.id;
      saveDeck(false);
    }
  }

  // Reload the pool FIRST so the just-saved card is in state.cards, THEN clear
  // the form. clearCreationForm auto-fills the next card number via
  // nextImportedCardNumber(), which scans state.cards - if we cleared before the
  // reload it would hand out the SAME number again and the next save would
  // overwrite this card. (That's the "new card replaces the last one" bug.)
  toast(`${card.name} saved`);
  await loadCardPool();
  if (!card.type) autoGuessTypesFor([projectCardKey(card)]);   // in the background
  clearCreationDraft();
  clearCreationForm(true);
  if (mode === "close") {
    closeCardCreationPanel();
  } else {
    // Ready for the next card.
    if (el.creationImageUrl) el.creationImageUrl.focus();
  }
}

function clearCreationForm(resetNumber = true) {
  el.cardCreationForm?.reset();
  state.editingCardId = "";
  state.creationImageData = "";
  if (el.creationImageUrl) el.creationImageUrl.value = "";
  // Hidden inputs aren't touched by reset().
  if (el.creationTypes) el.creationTypes.value = "";
  if (el.creationTypeInput) el.creationTypeInput.value = "";
  if (el.creationFileName) { el.creationFileName.hidden = true; el.creationFileName.textContent = ""; }
  if (resetNumber && el.creationCardNumber) el.creationCardNumber.value = nextImportedCardNumber();
  if (el.creationImagePreview) el.creationImagePreview.innerHTML = `<span>No image yet</span>`;
  if (el.creationStatus) el.creationStatus.textContent = "Ready";
  // Start a new card with no alt-art rows.
  clearAltArtRows();
  // Keep filing new cards into whatever collection you're browsing.
  preselectCreationCollection();
  syncCreationUi();
  showCreationTab("basic");
}

// Default the creation form's Collection dropdown to the collection currently
// open in the browser (if any), so cards you add while inside a collection go
// straight into it.
function preselectCreationCollection() {
  populateCollectionSelects();
  if (!el.creationCollection || !state.activeCollection) return;
  if (canAddToCollection(state.activeCollection)) el.creationCollection.value = state.activeCollection;
}

function previewCreationImageUrl(options = {}) {
  const url = el.creationImageUrl?.value.trim();
  if (!url || !el.creationImagePreview) return;
  state.creationImageData = url;
  el.creationImagePreview.innerHTML = `<img src="${escapeAttr(url)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'Could not load image URL'}))">`;
  syncCreationUi();
  // OCR works on URL images too when the host allows cross-origin reads;
  // runCardOcr degrades gracefully when it doesn't. (Typing a link only previews it;
  // the scan waits for the box to be committed.)
  if (options.scan !== false) runCardOcr(url);
}

async function previewCreationImage() {
  const file = el.creationImage.files?.[0];
  if (!file || !el.creationImagePreview) return;
  const imageDataUrl = await readFileAsDataUrl(file);
  state.creationImageData = imageDataUrl;
  el.creationImagePreview.innerHTML = `<img src="${escapeAttr(imageDataUrl)}" alt="">`;
  if (el.creationFileName) {
    el.creationFileName.textContent = `📎 ${file.name}`;
    el.creationFileName.hidden = false;
  }
  syncCreationUi();
  // OCR: try to auto-fill fields from the uploaded image (assist only).
  runCardOcr(imageDataUrl);
}

// =========================
// Card image OCR (assist-only auto-fill)
// =========================

function getOcrEnabled() {
  const stored = localStorage.getItem("optcgOcrEnabled");
  return stored === null ? true : stored === "true";
}

let tesseractLoadPromise = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => { tesseractLoadPromise = null; reject(new Error("OCR library failed to load")); };
    document.head.appendChild(script);
  });
  return tesseractLoadPromise;
}

// Reusable OCR worker so language data loads once, and so per-region character
// whitelists can be applied (digits-only for cost dramatically cuts misreads).
let ocrWorkerPromise = null;
function getOcrWorker(Tesseract) {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = Tesseract.createWorker("eng");
  }
  return ocrWorkerPromise;
}

// Set-code prefixes already known to the app ("BLH1", "JJK1", ...). OCR often
// picks up a stray glyph beside the printed number (e.g. "NBLH1-005"); if a
// known prefix appears inside the raw text we snap to it.
function knownSetPrefixes() {
  const prefixes = new Set();
  [...state.cards, ...loadImportedCards()].forEach(card => {
    const match = String(card.cardNumber || "").match(/^([A-Z0-9]{2,5})-\d+/i);
    if (match) prefixes.add(match[1].toUpperCase());
  });
  return prefixes;
}

// ── Card layout map ──────────────────────────────────────
// These cards follow the standard OPTCG frame, so every field sits in a fixed
// place. Fractions are relative to the detected CARD bounding box (not the
// image file), so padded or whitespace-framed scans still line up.
//
//   ┌─[cost]────────────────[power]───────┐
//   │                                     │
//   │                 art                 │
//   │                                     │
//   │           C H A R A C T E R         │  <- type band
//   │              Card Name              │
//   │                       [BLH1-033][R] │  <- number + rarity
//   └─────────────────────────────────────┘
//
// Counter, Attribute, Types and Effect Text are deliberately NOT read: each one
// cost an extra OCR pass (and the counter/attribute needed extra passes of their
// own), which roughly doubled scan time for fields that are quick to type by
// hand and were the least accurate of the set.
const CARD_REGIONS = {
  // x, y, w, h as fractions of the card box.
  cost:      { x: 0.010, y: 0.010, w: 0.170, h: 0.105 },
  power:     { x: 0.600, y: 0.010, w: 0.290, h: 0.080 },
  typeBand:  { x: 0.180, y: 0.850, w: 0.640, h: 0.042 },
  name:      { x: 0.080, y: 0.882, w: 0.840, h: 0.060 },
  number:    { x: 0.700, y: 0.962, w: 0.300, h: 0.036 }
};

// OPTCG frame colours, matched against the average hue/lightness of the card's
// outer border. Far more reliable than trying to OCR a colour name.
const FRAME_COLORS = [
  { name: "red",    hue: 0,   sat: 0.45 },
  { name: "yellow", hue: 52,  sat: 0.45 },
  { name: "green",  hue: 140, sat: 0.30 },
  { name: "blue",   hue: 205, sat: 0.35 },
  { name: "purple", hue: 285, sat: 0.25 }
];

// Pick the most plausible name line: the longest mostly-alphabetic line that
// isn't a frame label. Prevents the failure mode where a neighbouring band's
// text was pasted into the name field.
function pickNameLine(text) {
  const JUNK = /CHARACTER|EVENT|STAGE|LEADER|TOKEN|DON!!|Trigger|On Play|Blocker|Counter|\[|\]/i;
  return String(text || "")
    .split(/\n+/)
    .map(line => line.replace(/\s+/g, " ").trim())
    .filter(line => line.length >= 3 && line.length <= 40)
    .filter(line => !JUNK.test(line))
    .filter(line => (line.match(/[A-Za-z]/g) || []).length / line.length > 0.6)
    .sort((a, b) => b.length - a.length)[0] || "";
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h;
  if (max === r) h = ((g - b) / delta) % 6;
  else if (max === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

// Sample the outer frame (a thin ring inside the card edge, avoiding the art and
// the white page behind it) and classify it into an OPTCG colour.
function detectCardColor(ctx, cardX, cardY, cardW, cardH) {
  const inset = 0.012;   // step inside the black outline
  const band = 0.030;    // how thick a ring to sample
  const strips = [
    { x: inset, y: 0.30, w: band, h: 0.40 },                 // left edge
    { x: 1 - inset - band, y: 0.30, w: band, h: 0.40 },      // right edge
    { x: 0.30, y: 1 - inset - band, w: 0.40, h: band }       // bottom edge
  ];

  let r = 0, g = 0, b = 0, n = 0;
  strips.forEach(strip => {
    const sx = Math.round(cardX + cardW * strip.x);
    const sy = Math.round(cardY + cardH * strip.y);
    const sw = Math.max(1, Math.round(cardW * strip.w));
    const sh = Math.max(1, Math.round(cardH * strip.h));
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    for (let i = 0; i < data.length; i += 4) {
      // Ignore near-white pixels (page bleed / text on the frame).
      if (data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235) continue;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
  });

  if (!n) return "";
  r /= n; g /= n; b /= n;

  const { h, s, l } = rgbToHsl(r, g, b);

  // Very dark and/or unsaturated frames are black cards.
  if (l < 0.28 || s < 0.18) return "black";

  let best = "", bestDistance = Infinity;
  FRAME_COLORS.forEach(colour => {
    if (s < colour.sat - 0.2) return;
    let distance = Math.abs(h - colour.hue);
    if (distance > 180) distance = 360 - distance;   // hue wraps
    if (distance < bestDistance) { bestDistance = distance; best = colour.name; }
  });

  return bestDistance <= 40 ? best : "black";
}

// A full scan reads nine regions sequentially and takes a few seconds, which
// looked like nothing was happening. Report each step as it completes.
const SCAN_STEPS = [
  "Preparing image",
  "Finding card edges",
  "Reading cost",
  "Reading power",
  "Reading card type",
  "Reading name",
  "Reading card number",
  "Detecting colour"
];

function showScanProgress(stepIndex, labelOverride) {
  if (!el.scanProgress) return;

  el.scanProgress.hidden = false;
  const total = SCAN_STEPS.length;
  const clamped = Math.max(0, Math.min(stepIndex, total));
  const percent = Math.round((clamped / total) * 100);

  if (el.scanProgressFill) el.scanProgressFill.style.width = `${percent}%`;
  if (el.scanProgressLabel) {
    el.scanProgressLabel.textContent =
      `${labelOverride || SCAN_STEPS[clamped] || "Finishing"} — ${percent}%`;
  }
}

function hideScanProgress(finalLabel) {
  if (!el.scanProgress) return;

  if (finalLabel) {
    if (el.scanProgressFill) el.scanProgressFill.style.width = "100%";
    if (el.scanProgressLabel) el.scanProgressLabel.textContent = finalLabel;
    // Leave the completed bar up briefly so the result registers.
    window.setTimeout(() => { if (el.scanProgress) el.scanProgress.hidden = true; }, 1600);
    return;
  }

  el.scanProgress.hidden = true;
}

// Read every printed field from a card image and pre-fill the matching form
// controls. Assist only: it never locks a field and only fills fields the user
// hasn't set (or the auto-generated card #).
async function runCardOcr(source) {
  if (!getOcrEnabled() || !source) return;

  if (el.creationStatus) el.creationStatus.textContent = "Scanning image…";
  showScanProgress(0, "Loading scanner");
  try {
    const Tesseract = await loadTesseract();
    const worker = await getOcrWorker(Tesseract);
    const image = await loadImageSource(source);
    showScanProgress(1);

    // Composite onto white first: transparent PNG areas otherwise read as pure
    // black and wreck both region statistics and recognition.
    const base = document.createElement("canvas");
    base.width = image.naturalWidth;
    base.height = image.naturalHeight;
    const baseCtx = base.getContext("2d");
    baseCtx.fillStyle = "#ffffff";
    baseCtx.fillRect(0, 0, base.width, base.height);
    baseCtx.drawImage(image, 0, 0);

    // Find the card's actual bounding box so padded/whitespace-framed images
    // still map regions correctly (fractions are relative to the CARD, not the
    // file). Uses a 100px thumbnail for speed.
    const thumb = document.createElement("canvas");
    thumb.width = 100;
    thumb.height = 100;
    const thumbCtx = thumb.getContext("2d");
    thumbCtx.fillStyle = "#ffffff";
    thumbCtx.fillRect(0, 0, 100, 100);
    thumbCtx.drawImage(base, 0, 0, 100, 100);
    const tp = thumbCtx.getImageData(0, 0, 100, 100).data;
    const rowHasInk = new Array(100).fill(0);
    const colHasInk = new Array(100).fill(0);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const i = (y * 100 + x) * 4;
        const gray = 0.299 * tp[i] + 0.587 * tp[i + 1] + 0.114 * tp[i + 2];
        if (gray < 240) { rowHasInk[y]++; colHasInk[x]++; }
      }
    }
    const firstIdx = arr => arr.findIndex(v => v > 3);
    const lastIdx = arr => arr.length - 1 - [...arr].reverse().findIndex(v => v > 3);
    let top = firstIdx(rowHasInk), bottom = lastIdx(rowHasInk);
    let left = firstIdx(colHasInk), right = lastIdx(colHasInk);
    if (top < 0 || bottom <= top || left < 0 || right <= left) {
      top = 0; bottom = 99; left = 0; right = 99;
    }
    const cardX = (left / 100) * base.width;
    const cardY = (top / 100) * base.height;
    const cardW = ((right - left + 1) / 100) * base.width;
    const cardH = ((bottom - top + 1) / 100) * base.height;

    // Upscaled, grayscaled, contrast-boosted crop of a card-relative region.
    // Dark regions (white-on-black bars like the name plate) are auto-inverted -
    // Tesseract reads dark-on-light far better than the reverse.
    const crop = (region, scale = 4) => {
      const { x: fx, y: fy, w: fw, h: fh, rotate = 0 } = region;
      const sx = cardX + cardW * fx;
      const sy = cardY + cardH * fy;
      const sw = Math.max(1, Math.round(cardW * fw));
      const sh = Math.max(1, Math.round(cardH * fh));

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const swapAxes = rotate === 90 || rotate === -90;
      canvas.width = (swapAxes ? sh : sw) * scale;
      canvas.height = (swapAxes ? sw : sh) * scale;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.save();
      // The COUNTER value is printed sideways down the left edge; rotate it
      // upright so Tesseract can read it at all.
      if (rotate) {
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((rotate * Math.PI) / 180);
        ctx.translate(-(sw * scale) / 2, -(sh * scale) / 2);
      }
      ctx.drawImage(base, Math.round(sx), Math.round(sy), sw, sh, 0, 0, sw * scale, sh * scale);
      ctx.restore();

      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = pixels.data;
      let luminanceSum = 0;
      for (let i = 0; i < d.length; i += 4) {
        luminanceSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      }
      const invert = (luminanceSum / (d.length / 4)) < 128;
      for (let i = 0; i < d.length; i += 4) {
        let gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (invert) gray = 255 - gray;
        // Push toward black/white around the midpoint to sharpen glyph edges.
        const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.8 + 128));
        d[i] = d[i + 1] = d[i + 2] = boosted;
      }
      ctx.putImageData(pixels, 0, 0);
      return canvas;
    };

    // Regions run sequentially because the shared worker's parameters are
    // stateful. psm = page segmentation mode: telling Tesseract "this is a
    // single word/line" rather than a page is a large accuracy win on the
    // small, isolated numbers this layout uses.
    const PSM = { BLOCK: "6", LINE: "7", WORD: "8", CHAR: "10", RAW_LINE: "13" };
    const ocrRegion = async (region, { whitelist = "", psm = PSM.LINE, scale = 4 } = {}) => {
      try {
        await worker.setParameters({
          tessedit_char_whitelist: whitelist,
          tessedit_pageseg_mode: psm
        });
        const result = await worker.recognize(crop(region, scale));
        return String(result?.data?.text || "").trim();
      } catch {
        return "";
      }
    };

    const DIGITS = "0123456789";
    const SETCHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-";
    const WORDCHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .,'-/&!";

    showScanProgress(2);
    const costText  = await ocrRegion(CARD_REGIONS.cost,     { whitelist: DIGITS, psm: PSM.CHAR, scale: 6 });
    showScanProgress(3);
    const powerText = await ocrRegion(CARD_REGIONS.power,    { whitelist: DIGITS, psm: PSM.WORD, scale: 5 });
    showScanProgress(4);
    const typeText  = await ocrRegion(CARD_REGIONS.typeBand, { whitelist: WORDCHARS, psm: PSM.LINE });
    showScanProgress(5);
    const nameText  = await ocrRegion(CARD_REGIONS.name,     { whitelist: WORDCHARS, psm: PSM.LINE });
    showScanProgress(6);
    const setText   = await ocrRegion(CARD_REGIONS.number,   { whitelist: SETCHARS, psm: PSM.LINE, scale: 6 });

    // Only ever fill a field the user has left blank.
    const fillInput = (field, value) => {
      if (field && value && !field.value.trim()) field.value = value;
    };
    const fillSelect = (field, value) => {
      if (!field || !value || field.value !== "") return false;
      const wanted = String(value).toLowerCase();
      const option = [...field.options].find(o => o.value.toLowerCase() === wanted);
      if (option) { field.value = option.value; return true; }
      return false;
    };

    const filled = [];

    // Cost -> top-left circle. Single-character read, digits only.
    const costMatch = costText.match(/\d{1,2}/);
    if (costMatch && Number(costMatch[0]) <= 10 && fillSelect(el.creationCost, costMatch[0])) {
      filled.push(`cost ${costMatch[0]}`);
    }

    // Power -> top-right. Always a multiple of 1000 on these cards, so snap to
    // the nearest thousand and reject anything outside the printable range.
    const powerDigits = powerText.replace(/\D/g, "");
    if (powerDigits && el.creationPower && !el.creationPower.value.trim()) {
      let power = Number(powerDigits);
      if (power > 0 && power <= 15000) {
        power = Math.round(power / 1000) * 1000;
        if (power > 0) {
          el.creationPower.value = String(power);
          filled.push(`power ${power}`);
        }
      }
    }

    // Card type -> the band above the name.
    const typeUpper = typeText.toUpperCase();
    const category = ["LEADER", "CHARACTER", "STAGE", "EVENT", "TOKEN"]
      .find(type => typeUpper.includes(type));
    if (category && fillSelect(el.creationCategory, category.toLowerCase())) {
      filled.push(category.toLowerCase());
    }

    // Colour -> read from the frame pixels, not from text (no OCR pass needed).
    showScanProgress(7);
    const frameColor = detectCardColor(baseCtx, cardX, cardY, cardW, cardH);
    if (frameColor && fillSelect(el.creationColors, frameColor)) {
      filled.push(frameColor);
    }

    // Name -> the line directly under the type band.
    const nameCandidate = pickNameLine(nameText);
    if (nameCandidate) {
      fillInput(el.creationName, nameCandidate);
      filled.push(`name "${nameCandidate}"`);
    }

    // Set number -> snap to a known set prefix when one appears in the raw text
    // (fixes stray leading glyphs like "NBLH1-005"), else fall back to pattern.
    if (el.creationCardNumber) {
      const current = el.creationCardNumber.value.trim();
      if (!current || /^JJBA-\d+$/i.test(current)) {
        const raw = setText.replace(/\s+/g, "").toUpperCase();
        let setNumber = "";
        for (const prefix of knownSetPrefixes()) {
          const snapped = raw.match(new RegExp(`${prefix}-?(\\d{2,3})`));
          if (snapped) { setNumber = `${prefix}-${snapped[1]}`; break; }
        }
        if (!setNumber) {
          const match = raw.match(/[A-Z]{2,4}\d{0,2}-\d{2,3}/);
          if (match) setNumber = match[0];
        }
        if (setNumber) {
          el.creationCardNumber.value = setNumber;
          filled.push(setNumber);
        }
      }
    }

    onCreationFieldChanged();
    if (el.creationStatus) {
      el.creationStatus.textContent = filled.length
        ? `Scan complete — read ${filled.join(", ")}. Please review.`
        : "Scan complete — nothing recognised, please fill the fields manually";
    }
    hideScanProgress(filled.length
      ? `Done — ${filled.length} field${filled.length === 1 ? "" : "s"} read`
      : "Done — nothing recognised");
  } catch (error) {
    console.warn("Card OCR unavailable:", error);
    if (el.creationStatus) el.creationStatus.textContent = "Auto-scan unavailable — fill fields manually";
    hideScanProgress("Scan failed");
  }
}

async function importCardFromForm(event) {
  event.preventDefault();
  const file = el.importImage.files?.[0];

  if (!file) {
    toast("Upload a card image first");
    return;
  }

  if (!el.importName.value.trim()) {
    toast("Name is required");
    return;
  }

  const imageDataUrl = await compressImageDataUrl(await readFileAsDataUrl(file));
  // Publish only this card - see publishSingleCard.
  const [card] = await compressImportedCardImages([importedCardFromForm(imageDataUrl)]);
  if (!await publishSingleCard(card)) return;
  el.cardImportForm.reset();
  el.importCardNumber.value = nextImportedCardNumber();
  toast(`${card.name} imported`);
  await loadCardPool();
}

async function deleteImportedCard(cardOrId) {
  // Accept either a resolved card object (preferred — unambiguous) or an id.
  const card = (cardOrId && typeof cardOrId === "object") ? cardOrId : getCard(cardOrId);
  const cardId = card?.id || cardOrId;

  if (!card?.imported) {
    toast("Only imported cards can be deleted from here");
    return;
  }

  // Deleting also publishes to the shared library, so it needs an account and
  // must obey the same collection/ownership permissions as editing.
  if (!window.ccAccount || !window.ccAccount.requireAccount("Sign in to delete cards.")) return;
  if (!canManageCollectionCard(card)) {
    toast("You don't have permission to delete cards in this collection.");
    return;
  }

  if (!window.confirm(`Delete ${card.name} from your custom library?`)) return;

  // Delete this ONE card explicitly. This used to re-save the entire library
  // minus this card, which meant any hiccup loading the library silently
  // deleted everything that failed to load.
  const library = await getCardLibrary();
  if (library) {
    try {
      const { tombstoned } = await library.deleteSharedCard(card || card.cardNumber || cardId);
      if (!tombstoned) {
        toast("Deleted, but publish database.rules.json or it may come back");
      }
    } catch (error) {
      console.error(error);
      toast(`Delete failed: ${error.message}`);
      return;
    }
  } else {
    // No shared library (offline / static-only): fall back to the local layer.
    const remaining = (await loadProjectCards())
      .filter(existing => existing.id !== cardId && existing.cardNumber !== cardId);
    if (!await saveProjectCardsLocally(remaining)) return;
  }

  delete state.deck[cardId];
  if (state.leaderId === cardId) state.leaderId = "";
  saveDeck(false);
  await loadCardPool();
  toast(`${card.name} deleted`);
}

// The single admin account allowed to change a collection's "Allowed editors"
// list. Matched on the signed-in account's email (case-insensitive).
const ADMIN_EMAIL = "goldrush071710@gmail.com";
function isAdminAccount() {
  const u = window.ccAccount?.user;
  if (!u) return false;
  // Check every email linked to the account (primary + each provider), so a
  // Google admin still matches even after linking a username/password login that
  // changed the primary email to the synthetic <username>@... address.
  const emails = Array.isArray(u.emails) && u.emails.length
    ? u.emails
    : [u.email].filter(Boolean);
  return emails.map(e => String(e).trim().toLowerCase()).includes(ADMIN_EMAIL);
}

// ── Custom board images (playmat / card back / DON!! back) ────────────────
// Uploaded in Settings, stored as data URLs in localStorage, and read by the
// game (self.js applyCustomImages) as CSS variables. Personal per device. Keys
// must match self.js's CUSTOM_IMAGE_KEYS.
const CUSTOM_IMAGE_KEYS = {
  playmat: "custom-img-playmat-v1",
  cardBack: "custom-img-cardback-v1",
  donBack: "custom-img-donback-v1"
};
const CUSTOM_IMAGE_PREVIEW_IDS = {
  playmat: "customPlaymatPreview",
  cardBack: "customCardBackPreview",
  donBack: "customDonBackPreview"
};

function readCustomImage(kind) {
  try { return localStorage.getItem(CUSTOM_IMAGE_KEYS[kind]) || ""; } catch { return ""; }
}

function refreshCustomImagePreview(kind) {
  const data = readCustomImage(kind);
  const preview = document.getElementById(CUSTOM_IMAGE_PREVIEW_IDS[kind]);
  if (preview) {
    preview.style.backgroundImage = data ? `url("${data}")` : "";
    preview.classList.toggle("has-image", Boolean(data));
  }
  const clearBtn = document.querySelector(`[data-custom-image-clear="${kind}"]`);
  if (clearBtn) clearBtn.hidden = !data;
}

async function handleCustomImageUpload(kind, file) {
  if (!file) return;
  try {
    const compressed = await compressImageDataUrl(await readFileAsDataUrl(file));
    localStorage.setItem(CUSTOM_IMAGE_KEYS[kind], compressed);
    syncPush(CUSTOM_IMAGE_KEYS[kind]);
    refreshCustomImagePreview(kind);
    toast("Image saved — it shows in your next game");
  } catch (error) {
    console.warn(error);
    // localStorage quota is the usual failure for a big image.
    toast("Couldn't save that image — try a smaller one");
  }
}

function clearCustomImage(kind) {
  // Store "" (not remove) so the cleared state SYNCS to other devices - the
  // debounced push reads localStorage later, and a removed key would read null
  // and skip. readCustomImage treats "" as "no image".
  try { localStorage.setItem(CUSTOM_IMAGE_KEYS[kind], ""); } catch {}
  syncPush(CUSTOM_IMAGE_KEYS[kind]);
  refreshCustomImagePreview(kind);
  toast("Image removed");
}

function setupCustomImages() {
  document.querySelectorAll("[data-custom-image-input]").forEach(input => {
    input.addEventListener("change", event => {
      const kind = input.getAttribute("data-custom-image-input");
      handleCustomImageUpload(kind, event.target.files?.[0]);
      input.value = "";
    });
  });
  document.querySelectorAll("[data-custom-image-clear]").forEach(btn => {
    btn.addEventListener("click", () => clearCustomImage(btn.getAttribute("data-custom-image-clear")));
  });
  // The playmat has its own editor (crop, look, zones, computer/phone preview).
  document.querySelectorAll("[data-playmat-studio]").forEach(btn => {
    btn.addEventListener("click", () => openPlaymatStudioDialog());
  });
  Object.keys(CUSTOM_IMAGE_KEYS).forEach(refreshCustomImagePreview);
  document.addEventListener("cc-sync-applied", () => Object.keys(CUSTOM_IMAGE_KEYS).forEach(refreshCustomImagePreview));
}

function openPlaymatStudioDialog(file = null) {
  import("./js/playmatStudio.js?v=264")
    .then(mod => mod.openPlaymatStudio({
      file,
      toast,
      sync: syncPush,
      onSaved: () => refreshCustomImagePreview("playmat")
    }))
    .catch(error => {
      console.warn(error);
      toast("Couldn't open the playmat studio — check your connection and try again.");
    });
}

// New / edit collection dialog. slug = null creates a new one; otherwise edits
// the existing collection's name + cover image.
function openCollectionEditor(slug = null) {
  const existing = slug ? CARD_COLLECTIONS.find(entry => entry.slug === slug) : null;
  document.getElementById("collectionEditorOverlay")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "collectionEditorOverlay";
  overlay.className = "collection-editor-overlay";
  overlay.innerHTML = `
    <div class="collection-editor">
      <h2>${existing ? "Edit collection" : "New collection"}</h2>
      <label>Name
        <input type="text" id="colEditName" maxlength="40" placeholder="e.g. My Custom Set" value="${escapeAttr(existing?.name || "")}">
      </label>
      <label>Cover image URL <small style="opacity:.6">(optional)</small>
        <input type="url" id="colEditImageUrl" placeholder="https://…" value="${escapeAttr(existing?.image && !String(existing.image).startsWith("data:") ? existing.image : "")}">
      </label>
      <label>…or upload an image
        <input type="file" id="colEditImageFile" accept="image/png,image/jpeg,image/webp">
      </label>
      ${canManageCollectionSettings(existing) ? `
      <div class="col-edit-mgmt" style="text-align:left;display:flex;flex-direction:column;gap:12px;margin-top:4px;">
        <div>
          <label>Allowed editors <small style="opacity:.6">(can edit this collection's cards)</small></label>
          <input type="text" data-picker-search="editors" placeholder="Search accounts…" autocomplete="off" style="margin-top:4px">
          <div data-picker-list="editors" class="cc-account-list" style="max-height:150px;overflow:auto;border:1px solid var(--line,#333);border-radius:8px;padding:6px;margin-top:6px;display:flex;flex-direction:column;gap:2px;"><div style="opacity:.6;padding:6px;">Loading accounts…</div></div>
        </div>
        <div>
          <label>Co-owners <small style="opacity:.6">(can also edit this collection's cards)</small></label>
          <input type="text" data-picker-search="coOwners" placeholder="Search accounts…" autocomplete="off" style="margin-top:4px">
          <div data-picker-list="coOwners" class="cc-account-list" style="max-height:150px;overflow:auto;border:1px solid var(--line,#333);border-radius:8px;padding:6px;margin-top:6px;display:flex;flex-direction:column;gap:2px;"><div style="opacity:.6;padding:6px;">Loading accounts…</div></div>
        </div>
        ${existing ? `
        <div>
          <label>Transfer ownership <small style="opacity:.6">(hands this collection to another account)</small></label>
          <div style="display:flex;gap:8px;margin-top:4px;">
            <select data-transfer-select style="flex:1;min-width:0"><option value="">Loading accounts…</option></select>
            <button type="button" class="red-button" data-transfer-btn>Transfer</button>
          </div>
        </div>` : ""}
      </div>` : ""}
      <div class="collection-editor-preview" id="colEditPreview">${
        existing?.image ? `<img src="${escapeAttr(existing.image)}" alt="">` : `<span>No image</span>`
      }</div>
      <div class="collection-editor-actions">
        <button type="button" class="ghost" id="colEditCancel">Cancel</button>
        <button type="button" class="red-button" id="colEditSave">${existing ? "Save changes" : "Create collection"}</button>
      </div>
      ${canDeleteCollection(existing) ? `
      <div class="col-edit-prefix" style="text-align:left;display:flex;flex-direction:column;gap:8px;margin-top:4px;padding-top:12px;border-top:1px solid var(--line,#333);">
        <label>Delete cards by card number <small style="opacity:.6">(every card in this collection whose number starts with this, e.g. NTDO)</small>
          <input type="text" data-prefix-input placeholder="e.g. NTDO" autocomplete="off" maxlength="30" style="margin-top:4px">
        </label>
        <p data-prefix-found style="margin:0;opacity:.85;line-height:1.45;" aria-live="polite">Type the start of the card numbers to find them.</p>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="red-button" data-prefix-delete disabled>Delete these cards</button>
        </div>
      </div>
      <div class="col-edit-delete" style="text-align:left;display:flex;flex-direction:column;gap:8px;margin-top:4px;padding-top:12px;border-top:1px solid var(--line,#333);">
        <button type="button" class="ghost danger" data-col-delete style="align-self:flex-start">Delete this collection…</button>
        <div data-col-delete-confirm style="display:none;flex-direction:column;gap:8px;">
          <p style="margin:0;line-height:1.45;">Delete <strong>${escapeHtml(existing.name || existing.slug)}</strong> and its <strong>${collectionCardsOf(existing.slug).length} card(s)</strong> for everyone? This can't be undone. Decks that use these cards will show them as missing.</p>
          <label>Type the collection's name to confirm
            <input type="text" data-col-delete-name autocomplete="off" placeholder="${escapeAttr(existing.name || existing.slug)}" style="margin-top:4px">
          </label>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="ghost" data-col-delete-cancel>Keep it</button>
            <button type="button" class="red-button" data-col-delete-go disabled>Delete forever</button>
          </div>
          <p data-col-delete-status style="margin:0;opacity:.8;" aria-live="polite"></p>
        </div>
      </div>` : ""}
    </div>
  `;
  document.body.appendChild(overlay);

  let uploadedDataUrl = "";
  const preview = overlay.querySelector("#colEditPreview");
  const urlInput = overlay.querySelector("#colEditImageUrl");
  const fileInput = overlay.querySelector("#colEditImageFile");

  // Owner/admin: populate the editors + co-owners pickers and the transfer
  // dropdown from every registered account (username + uid).
  if (canManageCollectionSettings(existing)) {
    (async () => {
      let accounts = [];
      try {
        const library = await getCardLibrary();
        accounts = (library?.listAllAccounts ? await library.listAllAccounts() : []) || [];
      } catch (error) { console.warn("Account list unavailable:", error); }

      const fillPicker = (kind, preselected) => {
        const listEl = overlay.querySelector(`[data-picker-list="${kind}"]`);
        const searchEl = overlay.querySelector(`[data-picker-search="${kind}"]`);
        if (!listEl) return;
        const selected = new Set((preselected || []).map(e => String(e).toLowerCase()));
        let names = accounts.map(a => a.username);
        selected.forEach(n => { if (!names.includes(n)) names.push(n); }); // keep granted-but-missing
        names = [...new Set(names)].sort();
        listEl.innerHTML = names.length
          ? names.map(n => `
            <label class="cc-account-row" data-name="${escapeAttr(n)}" style="display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:6px;cursor:pointer;">
              <input type="checkbox" value="${escapeAttr(n)}" ${selected.has(n) ? "checked" : ""}>
              <span>${escapeHtml(n)}</span>
            </label>`).join("")
          : `<div style="opacity:.6;padding:6px;">No accounts found yet.</div>`;
        searchEl?.addEventListener("input", () => {
          const q = searchEl.value.trim().toLowerCase();
          listEl.querySelectorAll(".cc-account-row").forEach(row => {
            row.style.display = row.dataset.name.includes(q) ? "flex" : "none";
          });
        });
      };
      fillPicker("editors", existing?.editors || []);
      fillPicker("coOwners", existing?.coOwners || []);

      // Transfer-ownership dropdown (existing collections only).
      const transferSel = overlay.querySelector("[data-transfer-select]");
      if (transferSel) {
        transferSel.innerHTML = `<option value="">Choose an account…</option>` +
          accounts.map(a => `<option value="${escapeAttr(a.uid)}">${escapeHtml(a.username)}</option>`).join("");
      }
    })();

    overlay.querySelector("[data-transfer-btn]")?.addEventListener("click", async () => {
      const sel = overlay.querySelector("[data-transfer-select]");
      const newOwnerUid = sel?.value || "";
      const newOwnerName = sel?.selectedOptions?.[0]?.textContent || "that account";
      if (!newOwnerUid) { toast("Pick an account to transfer to"); return; }
      if (!confirm(`Transfer ownership of "${existing?.name || "this collection"}" to ${newOwnerName}? You will no longer be the owner.`)) return;
      // Persist the current dialog state plus the new owner.
      const name = overlay.querySelector("#colEditName").value.trim() || existing?.name || existing?.slug;
      const image = uploadedDataUrl || urlInput.value.trim() || existing?.image || "";
      const editors = [...new Set([...overlay.querySelectorAll('[data-picker-list="editors"] input:checked')].map(cb => cb.value.toLowerCase()))];
      const coOwners = [...new Set([...overlay.querySelectorAll('[data-picker-list="coOwners"] input:checked')].map(cb => cb.value.toLowerCase()))];
      close();
      await saveCollection({ slug: existing.slug, name, image, editors, coOwners, ownerUid: newOwnerUid });
      toast(`Ownership transferred to ${newOwnerName}`);
    });
  }

  const refreshPreview = (src) => {
    preview.innerHTML = src ? `<img src="${escapeAttr(src)}" alt="">` : `<span>No image</span>`;
  };

  urlInput.addEventListener("input", () => { uploadedDataUrl = ""; refreshPreview(urlInput.value.trim()); });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      uploadedDataUrl = await compressImageDataUrl(await readFileAsDataUrl(file));
      urlInput.value = "";
      refreshPreview(uploadedDataUrl);
    } catch (error) {
      toast("Could not read that image");
    }
  });

  const close = () => overlay.remove();
  overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
  overlay.querySelector("#colEditCancel").addEventListener("click", close);

  overlay.querySelector("#colEditSave").addEventListener("click", async () => {
    if (!window.ccAccount || !window.ccAccount.requireAccount("You need an account to create or edit collections.")) {
      return;
    }
    const name = overlay.querySelector("#colEditName").value.trim();
    if (!name) { toast("Give the collection a name"); return; }
    const image = uploadedDataUrl || urlInput.value.trim() || existing?.image || "";
    const targetSlug = existing?.slug || collectionSlugFromName(name);
    // Collect editors + co-owners from the pickers — but only when this account
    // may manage the collection. For anyone else pass undefined so saveCollection
    // preserves the existing grants instead of wiping them.
    const canManage = canManageCollectionSettings(existing);
    const editors = canManage
      ? [...new Set([...overlay.querySelectorAll('[data-picker-list="editors"] input:checked')].map(cb => String(cb.value).trim().toLowerCase()).filter(Boolean))]
      : undefined;
    const coOwners = canManage
      ? [...new Set([...overlay.querySelectorAll('[data-picker-list="coOwners"] input:checked')].map(cb => String(cb.value).trim().toLowerCase()).filter(Boolean))]
      : undefined;
    // New collection -> the creator becomes the owner. Existing -> keep its owner
    // (transfer is a separate button).
    const ownerUid = existing?.ownerUid || (window.ccAccount?.uid?.() || "");
    close();
    await saveCollection({ slug: targetSlug, name, image, editors, coOwners, ownerUid });
    toast(existing ? "Collection updated" : `Created "${name}"`);
    // Jump straight into a brand-new collection so it's obvious it worked.
    if (!existing) openCollection(targetSlug);
  });

  if (canDeleteCollection(existing)) {
    wirePrefixDelete(overlay, existing);
    wireCollectionDelete(overlay, existing, close);
  }

  overlay.querySelector("#colEditName").focus();
}

// The owner (or the admin) may delete a collection - never the official list, the
// "Everything else" bucket or the all-collections view.
function canDeleteCollection(existing) {
  return Boolean(existing && existing.slug && !existing.official
    && !UNDELETABLE_COLLECTIONS.includes(existing.slug)
    && canManageCollectionSettings(existing));
}

// The cards in a collection that this page knows about (the library adds any others).
function collectionCardsOf(slug) {
  return state.cards.filter(card => card && !card.omniLeader && normalizeCollectionSlug(card.collection) === slug);
}

// The cards in a collection whose card number starts with `prefix` (case doesn't
// matter): "NTDO" finds NTDO-001, NTDO-002, ... whatever comes after.
function collectionCardsWithPrefix(slug, prefix) {
  const want = String(prefix || "").trim().toLowerCase();
  if (!want) return [];
  return collectionCardsOf(slug)
    .filter(card => String(card.cardNumber || card.id || "").toLowerCase().startsWith(want))
    .sort((a, b) => String(a.cardNumber).localeCompare(String(b.cardNumber), undefined, { numeric: true }));
}

// Edit collection: delete every card whose number starts with what's typed - for
// clearing out a whole set that was uploaded into the wrong collection. One card at
// a time through the library's normal delete, a few at once.
function wirePrefixDelete(overlay, existing) {
  const input = overlay.querySelector("[data-prefix-input]");
  const found = overlay.querySelector("[data-prefix-found]");
  const go = overlay.querySelector("[data-prefix-delete]");
  if (!input || !found || !go) return;
  let matches = [];

  const refresh = () => {
    matches = collectionCardsWithPrefix(existing.slug, input.value);
    const typed = input.value.trim();
    if (!typed) {
      found.textContent = "Type the start of the card numbers to find them.";
    } else if (!matches.length) {
      found.textContent = `No cards in this collection start with "${typed}".`;
    } else {
      const shown = matches.slice(0, 8).map(card => `${card.cardNumber} ${card.name}`).join(", ");
      found.textContent = `Finds ${matches.length} card${matches.length === 1 ? "" : "s"}: ${shown}${matches.length > 8 ? `, and ${matches.length - 8} more` : ""}.`;
    }
    go.disabled = !matches.length;
    go.textContent = matches.length ? `Delete these ${matches.length} card${matches.length === 1 ? "" : "s"}` : "Delete these cards";
  };
  input.addEventListener("input", refresh);

  go.addEventListener("click", async () => {
    const cards = matches.slice();
    if (!cards.length) return;
    if (!window.ccAccount || !window.ccAccount.requireAccount("Sign in to delete cards.")) return;
    const first = cards[0].cardNumber, last = cards[cards.length - 1].cardNumber;
    if (!window.confirm(`Delete ${cards.length} card${cards.length === 1 ? "" : "s"} (${first}${cards.length > 1 ? ` … ${last}` : ""}) from "${existing.name || existing.slug}" for everyone? This can't be undone.`)) return;
    const library = await getCardLibrary();
    if (!library?.deleteSharedCard) { found.textContent = "Couldn't reach the card library - check your connection and try again."; return; }

    const controls = overlay.querySelectorAll("button, input, select");
    controls.forEach(control => { control.disabled = true; });
    let done = 0, failed = 0, notAllowed = 0;
    const gone = new Set();
    const queue = cards.slice();
    const worker = async () => {
      while (queue.length) {
        const card = queue.shift();
        if (!canManageCollectionCard(card)) { notAllowed++; continue; }
        try { await library.deleteSharedCard(card); gone.add(card.id); done++; }
        catch (error) { console.warn(`Couldn't delete ${card.cardNumber}:`, error); failed++; }
        found.textContent = `Deleting… ${done + failed + notAllowed} of ${cards.length}`;
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);

    // Drop them from the deck being built, too.
    Object.keys(state.deck || {}).forEach(id => { if (gone.has(id)) delete state.deck[id]; });
    if (gone.has(state.leaderId)) state.leaderId = "";
    if (gone.has(state.leaderId2)) state.leaderId2 = "";
    saveDeck();
    await loadCardPool();

    controls.forEach(control => { control.disabled = false; });
    refresh();
    const left = failed + notAllowed;
    found.textContent = `Deleted ${done} card${done === 1 ? "" : "s"}.`
      + (left ? ` ${left} couldn't be deleted${notAllowed ? " (you don't have permission for them)" : ""} - try again, or ask the admin.` : "");
    toast(`Deleted ${done} card${done === 1 ? "" : "s"}`);
  });
}

function wireCollectionDelete(overlay, existing, close) {
  const open = overlay.querySelector("[data-col-delete]");
  const box = overlay.querySelector("[data-col-delete-confirm]");
  const nameBox = overlay.querySelector("[data-col-delete-name]");
  const go = overlay.querySelector("[data-col-delete-go]");
  const status = overlay.querySelector("[data-col-delete-status]");
  const wanted = String(existing.name || existing.slug).trim().toLowerCase();

  // style.display, not [hidden]: the site's button and flex styles would override it.
  const showConfirm = (on) => { box.style.display = on ? "flex" : "none"; open.style.display = on ? "none" : ""; };
  open.addEventListener("click", () => { showConfirm(true); nameBox.focus(); });
  overlay.querySelector("[data-col-delete-cancel]").addEventListener("click", () => {
    showConfirm(false); nameBox.value = ""; go.disabled = true; status.textContent = "";
  });
  nameBox.addEventListener("input", () => { go.disabled = nameBox.value.trim().toLowerCase() !== wanted; });

  go.addEventListener("click", async () => {
    if (go.disabled) return;
    if (!window.ccAccount || !window.ccAccount.requireAccount("Sign in to delete a collection.")) return;
    const library = await getCardLibrary();
    if (!library?.deleteSharedCollectionWithCards) { status.textContent = "Couldn't reach the card library - check your connection and try again."; return; }

    const cards = collectionCardsOf(existing.slug);
    const keys = cards.map(card => card.__storageKey || (library.cardLibraryKey ? library.cardLibraryKey(card) : "")).filter(Boolean);
    overlay.querySelectorAll("button, input").forEach(control => { control.disabled = true; });
    status.textContent = "Deleting…";
    let result;
    try {
      result = await library.deleteSharedCollectionWithCards(existing.slug, keys,
        (done, total) => { status.textContent = `Deleting… ${done} of ${total} cards`; });
    } catch (error) {
      console.error(error);
      status.textContent = isPermissionDenied(error)
        ? "Only this collection's owner can delete it."
        : `Delete failed: ${error.message || error}`;
      overlay.querySelectorAll("button, input").forEach(control => { control.disabled = false; });
      go.disabled = nameBox.value.trim().toLowerCase() !== wanted;
      return;
    }

    // Drop the deleted cards from the deck being built.
    const gone = new Set(cards.map(card => card.id));
    Object.keys(state.deck || {}).forEach(id => { if (gone.has(id)) delete state.deck[id]; });
    if (gone.has(state.leaderId)) state.leaderId = "";
    if (gone.has(state.leaderId2)) state.leaderId2 = "";

    if (result.collectionDeleted) {
      deletedCollectionSlugs.add(existing.slug);
      customCollections = customCollections.filter(entry => entry.slug !== existing.slug);
      saveLocalCustomCollections(customCollections);
      applyCustomCollections(customCollections);
      if (state.activeCollection === existing.slug) state.activeCollection = null;
      close();
      toast(`Deleted "${existing.name || existing.slug}" and ${result.deleted} card(s)`);
    } else {
      status.textContent = `${result.deleted} card(s) deleted, but ${result.failed} couldn't be (you don't have permission for them), so the collection was kept. Ask the admin to finish it.`;
      overlay.querySelectorAll("button, input").forEach(control => { control.disabled = false; });
    }
    populateCollectionSelects();
    saveDeck();
    await loadCardPool();
  });
}

async function openCardForEditing(card) {
  if (!card?.imported) {
    toast("Only custom cards can be edited here");
    return;
  }

  // Editing publishes to the shared library, so it needs an account.
  if (!window.ccAccount || !window.ccAccount.requireAccount("Sign in to edit cards.")) {
    return;
  }

  // Permission: honor collection-level restrictions (owner + allowed editors +
  // admin) as well as per-card ownership. See canManageCollectionCard.
  if (!canManageCollectionCard(card)) {
    toast("You don't have permission to edit cards in this collection.");
    return;
  }

  initializeCardCreation();
  state.editingCardId = card.id;

  // The light pool drops base64 image + alt arts to save memory. Recover the FULL
  // card from the cache first, so the edit form shows the real image and alts -
  // and saving preserves them instead of writing back blanks (which would wipe the
  // card's art). URL-image cards keep their image in the pool, so this is a no-op
  // for them.
  let full = card;
  if (card.__storageKey && (card.__cachedImg || card.__altCount || !card.imageUrl)) {
    try {
      const library = await getCardLibrary();
      const cached = library && library.getCachedCard ? await library.getCachedCard(card.__storageKey) : null;
      if (cached) {
        const alts = Array.isArray(cached.altArts) ? cached.altArts.filter(Boolean)
          : (cached.altArts && typeof cached.altArts === "object") ? Object.values(cached.altArts).filter(Boolean)
          : (cached.altArt ? [cached.altArt] : []);
        full = { ...card, imageUrl: cached.image || card.imageUrl || "", altArts: alts, altArt: alts[0] || "" };
      } else if (card.__cachedImg || card.__altCount) {
        // The card's pictures live on the server and couldn't be fetched just now
        // (offline?). Opening the form without them would save the card back with
        // its alt arts missing - so don't.
        state.editingCardId = "";
        toast("Couldn't load this card's pictures - check your connection and try again.");
        return;
      }
    } catch (_) { /* fall back to the light card */ }
  }

  state.creationImageData = full.imageUrl || "";
  card = full;   // populate the rest of the form from the recovered card

  if (el.creationImage) el.creationImage.value = "";
  // Rebuild the alt-art rows from this card's existing arts, each holding its
  // stored image (kept unless the row is removed). New rows can be added on top.
  clearAltArtRows();
  cardArtList(card).slice(1).forEach(art => addAltArtRow(art));
  el.creationCardNumber.value = card.cardNumber || card.id;
  el.creationName.value = card.name || "";
  el.creationCategory.value = normalizeCategory(card.category || card.cardType);
  if (el.creationCollection) el.creationCollection.value = normalizeCollectionSlug(card.collection);
  setSelectValueWithFallback(el.creationColors, (card.colors || []).join(", "));
  setSelectValueWithFallback(el.creationCost, card.category === "leader" ? card.life || "" : card.cost || "");
  el.creationPower.value = card.power || "";
  setSelectValueWithFallback(el.creationCounter, card.counter || "");
  setCreationAttributes(card.attribute || "");
  el.creationTypes.value = card.type || "";
  setSelectValueWithFallback(el.creationRarity, card.rarity || "");
  // 0 is a real value here (unlimited), so don't collapse it with || "".
  if (el.creationCopyLimit) {
    const limit = Number(card.copyLimit);
    el.creationCopyLimit.value = String(Number.isFinite(limit) ? limit : DEFAULT_COPY_LIMIT);
  }
  setSelectValueWithFallback(el.creationKeywords, (card.keywords || []).join(", "));
  if (el.creationEffectText) el.creationEffectText.value = card.effect || card.effects || "";
  if (el.creationImagePreview) {
    el.creationImagePreview.innerHTML = card.imageUrl
      ? `<img src="${escapeAttr(card.imageUrl)}" alt="">`
      : `<span>No image yet</span>`;
  }
  if (el.creationStatus) el.creationStatus.textContent = `Editing ${card.name}`;
  if (el.savedDecksPanel) el.savedDecksPanel.hidden = true;
  if (el.cardCreationPanel) el.cardCreationPanel.hidden = false;
  clearTimeout(creationDraftTimer);
  if (el.creationFileName) { el.creationFileName.hidden = true; el.creationFileName.textContent = ""; }
  refreshCreationTypeSuggestions();
  syncCreationUi();
  showCreationTab("basic");
  updateCreationDraftBanner();
}

async function clearImportedCards() {
  const cards = await loadProjectCards();
  const legacyCards = loadImportedCards();
  if (!cards.length) {
    toast(legacyCards.length ? "Only legacy browser cards found. Clearing those now." : "No editable project cards to clear");
    if (legacyCards.length) localStorage.removeItem(CUSTOM_CARDS_KEY);
    return;
  }

  if (!window.confirm(`Delete ${cards.length} editable project card${cards.length === 1 ? "" : "s"}? Base set cards stay installed.`)) {
    return;
  }

  const importedIds = new Set(cards.flatMap(card => [card.id, card.cardNumber].filter(Boolean)));

  if (!await saveProjectCards([])) return;
  localStorage.removeItem(CUSTOM_CARDS_KEY);
  // Also drop this browser's local card layer, so "clear overrides" really does
  // return to the shipped set rather than leaving tombstones behind.
  localStorage.removeItem(LOCAL_PROJECT_CARDS_KEY);
  localStorage.removeItem(LOCAL_PROJECT_DELETIONS_KEY);
  Object.keys(state.deck).forEach(id => {
    if (importedIds.has(id)) delete state.deck[id];
  });
  if (importedIds.has(state.leaderId)) state.leaderId = "";
  saveDeck(false);
  await loadCardPool();
  toast("Editable project card overrides cleared");
}

function loadSavedDeck() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    state.leaderId = saved.leaderId || "";
    state.dualLeader = Boolean(saved.dualLeader);
    state.leaderId2 = saved.leaderId2 || "";
    state.unrestricted = Boolean(saved.unrestricted);
    state.deck = saved.deck || {};
    state.tokens = Array.isArray(saved.tokens) ? saved.tokens : [];
    state.startingCards = Array.isArray(saved.startingCards) ? saved.startingCards : [];
    state.deckName = saved.deckName || "";
    // Before v283 the browser's back/forward refill could drop the board background
    // colour's hex code into the deck name box, and this draft kept it. A name that is
    // exactly that code is that bug, not a name someone chose.
    if (state.deckName && state.deckName.toLowerCase() === (window.ccBoardBg?.get() || "")) state.deckName = "";
    el.deckName.value = state.deckName;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

// Auto-save the WORKING DRAFT so the deck survives a reload. This does NOT touch
// the named Saved Decks list - only the Save button does (saveDeckToLibrary).
// Called on every edit. It used to also call saveNamedDeck() here, which is why
// a saved deck was rewritten continuously while you were still building it.
function saveDeck() {
  state.deckName = el.deckName.value.trim();
  reconcileStartingCards();
  persistDraft();
  renderAll();
  queueDeckTableResize();
}

// Write the working draft to this device (and the account) without re-rendering.
function persistDraft() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    leaderId: state.leaderId,
    dualLeader: state.dualLeader,
    leaderId2: state.leaderId2,
    unrestricted: Boolean(state.unrestricted),
    deck: state.deck,
    tokens: state.tokens,
    startingCards: state.startingCards,
    deckName: state.deckName
  }));
  syncPush(STORAGE_KEY);
}

// Save the current deck into the named Saved Decks list. Overwrites a saved deck
// with the EXACT same name; otherwise adds a new one. Only the Save button runs
// this, so editing never disturbs your saved copy.
function saveDeckToLibrary() {
  saveDeck(); // keep the working draft in sync first

  const name = state.deckName || el.deckName.value.trim();
  if (!name) {
    toast("Name your deck before saving");
    el.deckName?.focus();
    return;
  }

  const existed = savedDecks().some(deck => deck.name === name);
  // saveNamedDeck() returns false only if localStorage is genuinely full - it
  // shows its own message then, so don't also claim the save succeeded.
  if (saveNamedDeck() === false) return;
  toast(existed ? `Overwrote "${name}"` : `Saved "${name}"`);
  renderSavedDecks();
}

function savedDecks() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_DECKS_KEY) || "[]");
  } catch {
    localStorage.removeItem(SAVED_DECKS_KEY);
    return [];
  }
}

// The saved decks in the order the player chose (see sortSavedDecks in decks.js),
// each with its index in storage - loading and deleting still go by that index.
function sortedSavedDecks() {
  const list = savedDecks().map((deck, index) => ({ deck, index }));
  return typeof window.sortSavedDecks === "function"
    ? window.sortSavedDecks(list, ({ deck }) => ({
      leaderId: deck.leaderId,
      leaderId2: deck.dualLeader ? deck.leaderId2 : "",
      savedAt: deck.savedAt,
      name: deck.name
    }))
    : list;
}

// The saved decks grouped by folder (see groupDecksByFolder in decks.js), each
// group in the chosen order. One { folder: null } group when there are no folders.
function savedDeckGroups(options = {}) {
  const list = sortedSavedDecks();
  return typeof window.groupDecksByFolder === "function"
    ? window.groupDecksByFolder(list, ({ deck }) => deck.name, options)
    : [{ folder: null, items: list }];
}

function deckFolderData() {
  return typeof window.getDeckFolders === "function" ? window.getDeckFolders() : { folders: [], assign: {} };
}

function askFolderName(current = "") {
  const name = String(window.prompt("Folder name:", current) || "").trim().slice(0, 40);
  return name || null;
}

// Make a folder; returns its id (or "" if cancelled).
function createDeckFolder() {
  const name = askFolderName();
  if (!name) return "";
  const data = deckFolderData();
  const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  data.folders.push({ id, name });
  window.saveDeckFolders?.(data);
  return id;
}

function renameDeckFolder(id) {
  const data = deckFolderData();
  const folder = data.folders.find(entry => entry.id === id);
  if (!folder) return;
  const name = askFolderName(folder.name);
  if (!name || name === folder.name) return;
  folder.name = name;
  window.saveDeckFolders?.(data);
}

// Deleting a folder never deletes decks: they just go back to "No folder".
function deleteDeckFolder(id) {
  const data = deckFolderData();
  const folder = data.folders.find(entry => entry.id === id);
  if (!folder) return;
  if (!window.confirm(`Delete the folder "${folder.name}"? Its decks stay - they just won't be in a folder.`)) return;
  data.folders = data.folders.filter(entry => entry.id !== id);
  Object.keys(data.assign).forEach(name => { if (data.assign[name] === id) delete data.assign[name]; });
  window.saveDeckFolders?.(data);
}

function moveDeckToFolder(deckName, folderId) {
  if (!deckName) return;
  const data = deckFolderData();
  if (folderId) data.assign[deckName] = folderId;
  else delete data.assign[deckName];
  window.saveDeckFolders?.(data);
}

// The practice picker's <option>s, inside an <optgroup> per folder when there are folders.
function practiceOptionsHtml(options, selected) {
  const optionHtml = option => `
            <option value="${escapeAttr(option.value)}" ${option.value === selected ? "selected" : ""} ${isPlayableDeckSnapshot(option.snapshot) ? "" : "disabled"}>
              ${escapeHtml(option.label)}${isPlayableDeckSnapshot(option.snapshot) ? "" : " - needs cards"}
            </option>`;
  let html = "";
  let open = null;
  options.forEach(option => {
    const group = option.group || "";
    if (group !== open) {
      if (open) html += "</optgroup>";
      if (group) html += `<optgroup label="${escapeAttr(group)}">`;
      open = group || null;
    }
    html += optionHtml(option);
  });
  if (open) html += "</optgroup>";
  return html;
}

function currentDeckSnapshot() {
  return {
    name: state.deckName || el.deckName.value.trim() || "Current Deck",
    leaderId: state.leaderId,
    dualLeader: state.dualLeader,
    leaderId2: state.leaderId2,
    unrestricted: Boolean(state.unrestricted),
    deck: { ...state.deck },
    tokens: [...state.tokens],
    startingCards: state.startingCards.map(e => ({ ...e })),
    savedAt: ""
  };
}

function deckSnapshotCount(deck) {
  return Object.values(deck || {}).reduce((sum, qty) => sum + Number(qty || 0), 0);
}

function isPlayableDeckSnapshot(snapshot) {
  // Gameplay only requires a valid leader - decks of any size may start.
  // The /50 count remains informational (see deck warnings), it is not enforced.
  return Boolean(snapshot?.leaderId && getCard(snapshot.leaderId));
}

function deckTextToSnapshot(deckDefinition) {
  const deck = {};
  String(deckDefinition?.deckText || "").trim().split(/\n+/).forEach(line => {
    const match = line.trim().match(/^(\d+)x(.+)$/);
    if (!match) return;
    const id = match[2].trim();
    deck[id] = (deck[id] || 0) + Number(match[1]);
  });

  return {
    name: deckDefinition?.name || "Template Deck",
    leaderId: deckDefinition?.leaderKey || "",
    deck,
    savedAt: ""
  };
}

function templateDeckOptions() {
  return (window.availableDecks || []).map(deckDefinition => ({
    value: `template:${deckDefinition.id}`,
    label: deckDefinition.name,
    snapshot: deckTextToSnapshot(deckDefinition)
  }));
}

function practiceDeckOptions() {
  const options = [
    {
      value: "current",
      label: "Current Deck",
      snapshot: currentDeckSnapshot()
    },
    ...(() => {
      const groups = savedDeckGroups();
      const foldered = groups.some(group => group.folder);
      return groups.flatMap(group => group.items.map(({ deck, index }) => ({
        value: `saved:${index}`,
        label: deck.name || `Saved Deck ${index + 1}`,
        snapshot: deck,
        group: foldered ? (group.folder ? `📁 ${group.folder.name}` : "No folder") : ""
      })));
    })(),
    ...templateDeckOptions()
  ];

  return options;
}

function practiceDeckSnapshot(choice) {
  if (choice === "current") return currentDeckSnapshot();
  if (String(choice || "").startsWith("template:")) {
    const deckId = String(choice).slice("template:".length);
    const deckDefinition = (window.availableDecks || []).find(deck => deck.id === deckId);
    return deckDefinition ? deckTextToSnapshot(deckDefinition) : null;
  }
  const match = String(choice || "").match(/^saved:(\d+)$/);
  if (!match) return null;
  return savedDecks()[Number(match[1])] || null;
}

function normalizePracticeDeckChoices() {
  const playable = practiceDeckOptions().filter(option => isPlayableDeckSnapshot(option.snapshot));
  if (!playable.length) return;
  ["player", "opponent"].forEach(key => {
    if (!isPlayableDeckSnapshot(practiceDeckSnapshot(state.practiceDecks[key]))) {
      state.practiceDecks[key] = playable[0].value;
    }
  });
}

function saveNamedDeck() {
  const name = state.deckName || el.deckName.value.trim() || `Deck ${new Date().toLocaleDateString()}`;
  const decks = savedDecks().filter(deck => deck.name !== name);
  decks.unshift({
    name,
    leaderId: state.leaderId,
    dualLeader: state.dualLeader,
    leaderId2: state.leaderId2,
    unrestricted: Boolean(state.unrestricted),
    deck: state.deck,
    tokens: state.tokens,
    startingCards: state.startingCards,
    savedAt: new Date().toISOString()
  });
  // NO arbitrary cap. A saved deck is a tiny {cardId: qty} map (plus a name and
  // two small arrays), so hundreds of them fit comfortably in localStorage. The
  // old `slice(0, N)` silently DELETED the oldest saved deck every time you saved
  // past the limit - that's the "making a new deck deletes an old one" bug. Keep
  // every deck; only a real storage-quota overflow (localStorage is ~5MB) can
  // stop a save, and a failed setItem leaves the existing list untouched, so we
  // just tell the user instead of losing anything.
  try {
    localStorage.setItem(SAVED_DECKS_KEY, JSON.stringify(decks));
    syncPush(SAVED_DECKS_KEY);
    return true;
  } catch (e) {
    toast("Storage is full - couldn't save. Delete a deck you no longer need, then try again.");
    return false;
  }
}

// ── Share a deck as text ─────────────────────────────────
// Format is deliberately simple and human-readable so it survives being pasted
// into chat/Discord and back out:
//
//   # Deck Name
//   Leader: BLH1-002
//   4x BLH1-036
//   3x BLH1-010
//   Token: JJBA-001
//
// Cards are referenced by card NUMBER, so importing works for anyone whose card
// pool has those cards (which the shared library provides).

function buildDeckText() {
  const lines = [];
  const name = state.deckName || el.deckName.value.trim();
  if (name) lines.push(`# ${name}`);

  if (state.leaderId) {
    const leader = getCard(state.leaderId);
    lines.push(`Leader: ${leader?.cardNumber || state.leaderId}`);
  }
  if (state.dualLeader && state.leaderId2) {
    const leader2 = getCard(state.leaderId2);
    lines.push(`Leader2: ${leader2?.cardNumber || state.leaderId2}`);
  }

  // Ordered the same way the deck list is shown, for a tidy paste.
  const shown = new Set();
  deckEntries().forEach(({ card, qty }) => {
    shown.add(card.id);
    lines.push(`${qty}x ${card.cardNumber || card.id}`);
  });

  // Export straight from the deck STATE for any entry deckEntries() couldn't
  // resolve to a pool card (e.g. the shared library hadn't finished loading).
  // The deck is keyed by the card's id/number, so exporting the key preserves
  // the card instead of silently dropping it from the list.
  Object.entries(state.deck || {}).forEach(([id, qty]) => {
    if (!shown.has(id) && qty > 0) lines.push(`${qty}x ${id}`);
  });

  (state.tokens || []).forEach(id => {
    const token = getCard(id);
    lines.push(`Token: ${token?.cardNumber || id}`);
  });

  return lines.join("\n");
}

// Turn the exact card NUMBER from a decklist line into the id our deck uses.
// Cards are keyed in state.deck by cardNumber, so this is mostly identity, but
// it validates the card actually exists in the pool.
function resolveDeckLineCard(rawNumber) {
  const wanted = String(rawNumber || "").trim().toLowerCase();
  if (!wanted) return null;
  return state.cards.find(card =>
    String(card.cardNumber || "").toLowerCase() === wanted ||
    String(card.id || "").toLowerCase() === wanted) || null;
}

// Parse a pasted decklist into { name, leaderId, deck, tokens, missing }.
// Lenient: accepts "4x NUM", "4 x NUM", "4 NUM", ignores blanks and # comments,
// and collects any card numbers it couldn't find so the user can be told.
function parseDeckShareText(text) {
  const result = { name: "", leaderId: "", leaderId2: "", dualLeader: false, deck: {}, tokens: [], missing: [] };

  String(text || "").split(/\r?\n/).forEach(rawLine => {
    const line = rawLine.trim();
    if (!line) return;

    // Deck name comment
    if (line.startsWith("#")) {
      if (!result.name) result.name = line.replace(/^#+/, "").trim();
      return;
    }

    const leader2Match = line.match(/^leader\s*2\s*[:=]\s*(.+)$/i);
    if (leader2Match) {
      const card = resolveDeckLineCard(leader2Match[1]);
      result.leaderId2 = card ? (card.id || card.cardNumber) : leader2Match[1].trim();
      result.dualLeader = true;
      if (!card) result.missing.push(leader2Match[1].trim());
      return;
    }

    const leaderMatch = line.match(/^leader\s*[:=]\s*(.+)$/i);
    if (leaderMatch) {
      const card = resolveDeckLineCard(leaderMatch[1]);
      // Keep the leader either way: the resolved id, or the raw number so it's
      // remembered (and resolves once the pool finishes loading) instead of lost.
      result.leaderId = card ? (card.id || card.cardNumber) : leaderMatch[1].trim();
      if (!card) result.missing.push(leaderMatch[1].trim());
      return;
    }

    const tokenMatch = line.match(/^tokens?\s*[:=]\s*(.+)$/i);
    if (tokenMatch) {
      // Allow "Token: A, B, C" or one per line.
      tokenMatch[1].split(/[,]/).forEach(part => {
        const raw = part.trim();
        if (!raw) return;
        const card = resolveDeckLineCard(part);
        const key = card ? (card.id || card.cardNumber) : raw;
        if (!result.tokens.includes(key)) result.tokens.push(key);
        if (!card) result.missing.push(raw);
      });
      return;
    }

    // "<qty> x <number>", "<qty>x<number>", or "<qty> <number>"
    const qtyMatch = line.match(/^(\d+)\s*x?\s*[:\s]?\s*(.+)$/i);
    if (qtyMatch) {
      const qty = Math.max(1, parseInt(qtyMatch[1], 10));
      const card = resolveDeckLineCard(qtyMatch[2]);
      // Keep the entry under the resolved id when known, otherwise under the raw
      // number - so a card the pool can't resolve yet is preserved, not dropped.
      const key = card ? (card.id || card.cardNumber) : qtyMatch[2].trim();
      result.deck[key] = (result.deck[key] || 0) + qty;
      if (!card) result.missing.push(qtyMatch[2].trim());
      return;
    }

    // A bare card number with no quantity = 1 copy.
    const bare = resolveDeckLineCard(line);
    const key = bare ? (bare.id || bare.cardNumber) : line;
    result.deck[key] = (result.deck[key] || 0) + 1;
    if (!bare) result.missing.push(line);
  });

  return result;
}

function importDeckFromText(text) {
  // Importing while the shared library is still loading would fail to resolve
  // most cards and then overwrite+save the broken result. Block until the pool
  // is ready so cards can't silently go missing.
  if (state.cardsLoading || !state.cards.length) {
    toast("Cards are still loading — wait a moment, then import again");
    return false;
  }

  const parsed = parseDeckShareText(text);

  const cardCount = Object.values(parsed.deck).reduce((sum, qty) => sum + qty, 0);
  if (!parsed.leaderId && !cardCount && !parsed.tokens.length) {
    toast("Nothing to import — paste a decklist first");
    return false;
  }

  state.leaderId = parsed.leaderId || "";
  state.dualLeader = Boolean(parsed.dualLeader && parsed.leaderId2);
  state.leaderId2 = state.dualLeader ? parsed.leaderId2 : "";
  state.deck = parsed.deck;
  state.tokens = parsed.tokens;
  // An imported list is a fresh deck; the text format doesn't carry starting
  // placements, so drop any left over from the previous deck.
  state.startingCards = [];
  state.deckName = parsed.name || state.deckName;
  if (el.deckName) el.deckName.value = state.deckName;

  saveDeck(); // persist as the working draft (not to the named list)

  if (parsed.missing.length) {
    const shown = parsed.missing.slice(0, 4).join(", ");
    toast(`Imported. ${parsed.missing.length} card${parsed.missing.length === 1 ? "" : "s"} not in your pool: ${shown}${parsed.missing.length > 4 ? "…" : ""}`);
  } else {
    toast(`Imported ${cardCount} card${cardCount === 1 ? "" : "s"}`);
  }
  return true;
}

// Classic Deck Builder bar extras (v301): Test hand and Most used cards (they
// were only in the newer layout), and two small menus that open on hover or click
// - Export List (the deck picture) and the cost Curve.
function setupDeckToolMenus() {
  document.querySelector("#testHandBtn")?.addEventListener("click", () => window.ccOpenHandTester?.());
  document.querySelector("#popularCardsBtn")?.addEventListener("click", () => window.ccOpenLeaderStats?.());

  const wraps = [...document.querySelectorAll(".deck-tools .deck-menu-wrap")];
  const setOpen = (wrap, open) => {
    wrap.classList.toggle("open", open);
    wrap.querySelector(".deck-menu-btn")?.setAttribute("aria-expanded", String(open));
    if (open && wrap.querySelector("#deckCurveMenu")) fillDeckCurveMenu();
  };
  wraps.forEach(wrap => {
    const button = wrap.querySelector(".deck-menu-btn");
    let closeTimer = null;
    wrap.addEventListener("mouseenter", () => {
      clearTimeout(closeTimer);
      wraps.forEach(other => { if (other !== wrap) setOpen(other, false); });
      setOpen(wrap, true);
    });
    // A short grace period, so moving down onto the list doesn't shut it.
    wrap.addEventListener("mouseleave", () => { clearTimeout(closeTimer); closeTimer = setTimeout(() => setOpen(wrap, false), 250); });
    button?.addEventListener("click", event => {
      event.stopPropagation();
      setOpen(wrap, !wrap.classList.contains("open"));
    });
    // Picking an item runs it (its own click handler) and closes the menu.
    wrap.querySelectorAll(".deck-menu [role=menuitem]").forEach(item =>
      item.addEventListener("click", () => setTimeout(() => setOpen(wrap, false), 0)));
  });
  document.addEventListener("click", event => {
    wraps.forEach(wrap => { if (!wrap.contains(event.target)) setOpen(wrap, false); });
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") wraps.forEach(wrap => setOpen(wrap, false));
  });
}

// The Curve menu: cards at each cost (0-8+) and the character / event / stage split.
function fillDeckCurveMenu() {
  const menu = document.querySelector("#deckCurveMenu");
  if (!menu) return;
  const entries = deckEntries();
  const buckets = Array(9).fill(0);
  const types = { character: 0, event: 0, stage: 0 };
  let total = 0;
  entries.forEach(({ card, qty }) => {
    const cost = Number(displayCost(card));
    buckets[Math.min(8, Number.isFinite(cost) ? Math.max(0, cost) : 0)] += qty;
    if (card.category in types) types[card.category] += qty;
    total += qty;
  });
  if (!total) {
    menu.innerHTML = `<p class="deck-curve-empty">Add cards to your deck to see its cost curve.</p>`;
    return;
  }
  const max = Math.max(1, ...buckets);
  const typeColor = { character: "#10b981", event: "#3b8eea", stage: "#e2b451" };
  menu.innerHTML = `
    <h5>Cost curve</h5>
    <div class="deck-curve-bars">${buckets.map((value, index) =>
      `<div class="deck-curve-col" title="${value} card${value === 1 ? "" : "s"} at cost ${index === 8 ? "8+" : index}"><em>${value || ""}</em><span style="height:${value ? Math.max(8, Math.round((value / max) * 100)) : 3}%"></span><small>${index === 8 ? "8+" : index}</small></div>`).join("")}</div>
    <h5>Card types</h5>
    <div class="deck-curve-types">${Object.entries(types).filter(([, value]) => value).map(([key, value]) =>
      `<span style="flex:${value};background:${typeColor[key]}"></span>`).join("")}</div>
    <div class="deck-curve-legend">${Object.entries(types).map(([key, value]) =>
      `<span><i style="background:${typeColor[key]}"></i>${key[0].toUpperCase() + key.slice(1)}s <b>${value}</b></span>`).join("")}</div>`;
}

// Deck Builder "Test hand": sample opening hands, mulligan, draws and the odds of
// drawing a card by a given turn (js/handTester.js, loaded on first use).
window.ccOpenHandTester = () => {
  if (state.cardsLoading) { toast("Cards are still loading — try again in a moment."); return; }
  if (deckMainCount() < 5) { toast("Add at least 5 cards to your deck to test hands."); return; }
  import("./js/handTester.js?v=2")
    .then(mod => mod.openHandTester({
      entries: () => deckEntries(),
      deckName: () => (el.deckName?.value || state.deckName || "").trim(),
      imageFor: (card) => resolveCardImageUrl(card)
    }))
    .catch(error => {
      console.warn(error);
      toast("Couldn't open the hand tester — check your connection and try again.");
    });
};

// Deck Builder "Popular cards": for a leader, the share of decks played online
// that ran each card and their average copies (js/leaderStats.js, loaded on first use).
window.ccOpenLeaderStats = () => {
  import("./js/leaderStats.js?v=2")
    .then(mod => mod.openLeaderStats({
      leaderId: state.dualLeader ? "" : (state.leaderId || ""),
      cardFor: (id) => getCard(id) || null,
      imageFor: (card) => resolveCardImageUrl(card),
      canAdd: (id) => {
        const card = getCard(id);
        return Boolean(card && card.category !== "leader" && state.leaderId && !state.dualLeader);
      },
      onAdd: (id) => {
        const before = state.deck[id] || 0;
        addToDeck(id);
        const card = getCard(id);
        if ((state.deck[id] || 0) > before && card) toast(`Added ${card.name} (${state.deck[id]} in deck)`);
      }
    }))
    .catch(error => {
      console.warn(error);
      toast("Couldn't open Popular cards — check your connection and try again.");
    });
};

// A tournament's published top deck -> the Deck Builder (Tournaments tab, "Open in
// Deck Builder"). deck = { name, leaderKey, leaderKey2?, deckText ("4xNUM" lines) }.
// It replaces the deck being edited, so ask first when there is one.
function openDeckFromTournament(deck) {
  if (!deck || (!deck.leaderKey && !deck.deckText)) return false;
  const lines = [];
  if (deck.name) lines.push(`# ${deck.name}`);
  if (deck.leaderKey) lines.push(`Leader: ${deck.leaderKey}`);
  if (deck.leaderKey2) lines.push(`Leader2: ${deck.leaderKey2}`);
  lines.push(String(deck.deckText || ""));
  const editing = Boolean(state.leaderId) || deckMainCount() > 0;
  if (editing && !window.confirm(`Open "${deck.name || "this deck"}" in the Deck Builder?\n\nIt replaces the deck you're editing there — save that one first if you want to keep it.`)) {
    return false;
  }
  showView("builder");
  return importDeckFromText(lines.join("\n"));
}

// Open the share panel in EXPORT mode: fill it with this deck's text and copy.
function openDeckExport() {
  if (state.cardsLoading) {
    toast("Cards are still loading — wait a moment, then export");
    return;
  }
  closeDeckSharePanels();
  const text = buildDeckText();
  if (el.deckShareTitle) el.deckShareTitle.textContent = "Export deck — copy and share this";
  if (el.deckShareText) { el.deckShareText.value = text; el.deckShareText.readOnly = true; }
  el.deckShareCopy?.removeAttribute("hidden");
  el.deckShareLoad?.setAttribute("hidden", "");
  el.deckSharePanel?.removeAttribute("hidden");
  el.deckShareText?.focus();
  el.deckShareText?.select();
}

// Open the share panel in IMPORT mode: empty, ready to paste.
function openDeckImport() {
  closeDeckSharePanels();
  if (el.deckShareTitle) el.deckShareTitle.textContent = "Import deck — paste a decklist, then Import";
  if (el.deckShareText) { el.deckShareText.value = ""; el.deckShareText.readOnly = false; }
  el.deckShareCopy?.setAttribute("hidden", "");
  el.deckShareLoad?.removeAttribute("hidden");
  el.deckSharePanel?.removeAttribute("hidden");
  el.deckShareText?.focus();
}

function closeDeckSharePanels() {
  el.deckSharePanel?.setAttribute("hidden", "");
}

// ── Export deck as a PNG image ───────────────────────────────────────────────
// Renders the current deck (leader + main deck) to a canvas — a header banner,
// a grid of the cards with their card numbers + copy counts, and Cost / Type /
// Counter distribution bars — then downloads it as a PNG. Card art comes from the
// same cache the builder uses (base64 for custom cards, so the canvas isn't
// tainted). Remote/official art is loaded with crossOrigin; a host without CORS
// (optcgapi, where the official cards' pictures live) is retried through the image
// proxy, and only if that fails too does the card show a name placeholder.
function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawImageCover(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function loadExportImage(url) {
  return new Promise(resolve => {
    const img = new Image();
    // data: URIs are same-origin (no taint); tag only remote URLs for CORS so a
    // CORS-enabled host can be captured, and a non-CORS one just fails to load.
    if (!/^data:/i.test(url)) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadCardImageForExport(card) {
  if (!card) return null;
  try {
    const url = await resolveCardImageUrl(card);
    if (!url) return null;
    const direct = await loadExportImage(url);
    if (direct || !/^https?:\/\//i.test(url)) return direct;
    // The proxy re-serves the picture with CORS, so it can go on the canvas.
    return await loadExportImage(`${IMAGE_PROXY}?url=${encodeURIComponent(url)}&w=440&we&output=jpg&q=88`);
  } catch {
    return null;
  }
}

function deckExportTitle(leader) {
  const name = (el.deckName?.value || "").trim();
  if (name) return name;
  if (leader) {
    const code = String(leader.cardNumber || "").split("-")[0];
    return (code ? `[${code}] ` : "") + (leader.name || "Deck");
  }
  return "Deck";
}

function drawDeckStats(ctx, x, y, w, h, entries) {
  const cost = {}, type = { character: 0, event: 0, stage: 0 };
  entries.forEach(({ card, qty }) => {
    const c = Math.min(7, Math.max(0, Number(card.cost || 0)));
    cost[c] = (cost[c] || 0) + qty;
    const cat = card.category === "event" ? "event" : card.category === "stage" ? "stage" : "character";
    type[cat] += qty;
  });

  const gap = 44;
  const groupW = (w - gap) / 2;   // two groups now (Counter chart removed)
  const groups = [
    { title: "Cost", color: "#2f8f86", bars: [1, 2, 3, 4, 5, 6, 7].map(k => ({ label: k === 7 ? "7+" : String(k), val: cost[k] || 0 })) },
    { title: "Type", color: "#a53d3d", bars: [["CHAR", "character"], ["EVENT", "event"], ["STAGE", "stage"]].map(([l, k]) => ({ label: l, val: type[k] || 0 })) }
  ];

  groups.forEach((g, gi) => {
    const gx = x + gi * (groupW + gap);
    // Section titles nudged up + left.
    ctx.fillStyle = "#fff"; ctx.font = "700 24px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText(g.title, gx - 8, y + 6);
    const barsY = y + 46, barsH = h - 92;
    const n = g.bars.length, step = groupW / n, bw = Math.min(66, step - 12);
    const maxVal = Math.max(1, ...g.bars.map(b => b.val));
    g.bars.forEach((b, bi) => {
      const bx = gx + bi * step + (step - bw) / 2;
      const bh = Math.max(3, Math.round((b.val / maxVal) * barsH));
      const by = barsY + (barsH - bh);
      ctx.fillStyle = g.color;
      roundRectPath(ctx, bx, by, bw, bh, 6); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "800 22px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(String(b.val), bx + bw / 2, by - 8);
      ctx.fillStyle = "rgba(255,255,255,.72)"; ctx.font = "600 17px system-ui, sans-serif";
      ctx.fillText(b.label, bx + bw / 2, barsY + barsH + 24);
    });
  });
}

// The deck to draw, or null (with a toast) when there's nothing to draw yet.
function deckImageSource() {
  if (state.cardsLoading) { toast("Cards are still loading — try again in a moment."); return null; }
  const leader = getCard(state.leaderId);
  const entries = deckEntries();
  if (!leader && !entries.length) { toast("Build a deck first, then export an image."); return null; }
  return { leader, entries };
}

// Draw the deck image (leader banner, card grid, stats) and return it as a PNG.
async function renderDeckImageBlob({ leader, entries }) {
  const cells = [];
  if (leader) cells.push({ card: leader, qty: 0, isLeader: true });
  entries.forEach(e => cells.push({ card: e.card, qty: e.qty, isLeader: false }));

  const imgs = await Promise.all(cells.map(c => loadCardImageForExport(c.card)));

  const COLS = 6, CARD_W = 220, CARD_H = 308, GAP = 18, PAD = 30, LABEL_H = 34;
  const HEADER_H = 190, STATS_H = 250;
  const width = PAD * 2 + COLS * CARD_W + (COLS - 1) * GAP;
  const rows = Math.max(1, Math.ceil(cells.length / COLS));
  const gridH = rows * (CARD_H + LABEL_H) + Math.max(0, rows - 1) * GAP;
  const height = HEADER_H + GAP + gridH + GAP + STATS_H + PAD;

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  ctx.fillStyle = "#111417";
  ctx.fillRect(0, 0, width, height);

  // Header banner.
  const hx = PAD, hy = PAD, hw = width - PAD * 2, hh = HEADER_H - PAD;
  ctx.save();
  roundRectPath(ctx, hx, hy, hw, hh, 14); ctx.clip();
  ctx.fillStyle = "#0b0d0f"; ctx.fillRect(hx, hy, hw, hh);
  if (cells[0] && cells[0].isLeader && imgs[0]) {
    drawImageCover(ctx, imgs[0], hx, hy, hw, hh);
    ctx.fillStyle = "rgba(0,0,0,.58)"; ctx.fillRect(hx, hy, hw, hh);
  }
  ctx.fillStyle = "#fff"; ctx.textAlign = "left";
  ctx.font = "800 42px system-ui, sans-serif";
  ctx.fillText(deckExportTitle(leader), hx + 30, hy + hh / 2 + 4, hw - 60);
  ctx.font = "500 24px system-ui, sans-serif"; ctx.fillStyle = "rgba(255,255,255,.82)";
  ctx.fillText(`${deckMainCount()} cards` + (leader ? ` · Leader: ${leader.name}` : ""), hx + 30, hy + hh / 2 + 42, hw - 60);
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,.15)"; ctx.lineWidth = 2;
  roundRectPath(ctx, hx, hy, hw, hh, 14); ctx.stroke();

  // Card grid.
  const gy = HEADER_H + GAP;
  cells.forEach((cell, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const x = PAD + col * (CARD_W + GAP);
    const y = gy + row * (CARD_H + LABEL_H + GAP);
    ctx.save();
    roundRectPath(ctx, x, y, CARD_W, CARD_H, 10); ctx.clip();
    if (imgs[i]) drawImageCover(ctx, imgs[i], x, y, CARD_W, CARD_H);
    else {
      ctx.fillStyle = "#20242a"; ctx.fillRect(x, y, CARD_W, CARD_H);
      ctx.fillStyle = "#cbd3da"; ctx.font = "600 17px system-ui, sans-serif"; ctx.textAlign = "center";
      wrapText(ctx, cell.card.name || "", x + CARD_W / 2, y + CARD_H / 2, CARD_W - 24, 22);
    }
    ctx.restore();
    ctx.strokeStyle = cell.isLeader ? "#f6c445" : "rgba(255,255,255,.18)";
    ctx.lineWidth = cell.isLeader ? 3 : 1.5;
    roundRectPath(ctx, x, y, CARD_W, CARD_H, 10); ctx.stroke();
    if (cell.isLeader) {
      const bw = 100, bh = 30, bx = x + 7, by = y + 7;
      ctx.fillStyle = "rgba(246,196,69,.94)"; roundRectPath(ctx, bx, by, bw, bh, 7); ctx.fill();
      ctx.fillStyle = "#111"; ctx.font = "800 17px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("LEADER", bx + bw / 2, by + bh - 9);
    } else if (cell.qty > 0) {
      const bw = 52, bh = 36, bx = x + CARD_W - bw - 7, by = y + 7;
      ctx.fillStyle = "rgba(0,0,0,.82)"; roundRectPath(ctx, bx, by, bw, bh, 8); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "800 24px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("×" + cell.qty, bx + bw / 2, by + bh - 9);
    }
    ctx.fillStyle = "rgba(255,255,255,.88)"; ctx.font = "600 18px ui-monospace, monospace"; ctx.textAlign = "center";
    ctx.fillText(cell.card.cardNumber || "", x + CARD_W / 2, y + CARD_H + 24, CARD_W);
  });

  // Stats.
  drawDeckStats(ctx, PAD, HEADER_H + GAP + gridH + GAP, width - PAD * 2, STATS_H - PAD, entries);

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("tainted or empty canvas")), "image/png");
  });
}

function deckImageFailed(err, verb) {
  console.error(`Deck image ${verb} failed:`, err);
  if (/taint|security|insecure/i.test(String(err && err.message))) {
    toast("Blocked: some card art is hotlinked from another site and can't be captured into an image.");
  } else if (err && err.name === "NotAllowedError") {
    toast("Your browser didn't allow copying the image — use Export/Import → Export as PNG instead.");
  } else {
    toast(`Deck image ${verb} failed — see console for details.`);
  }
}

function busyButton(btn, busyLabel) {
  const prevLabel = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = busyLabel; }
  return () => { if (btn) { btn.disabled = false; btn.textContent = prevLabel; } };
}

async function exportDeckImage() {
  const source = deckImageSource();
  if (!source) return;
  const done = busyButton(el.exportDeckImage, "Rendering…");
  try {
    const blob = await renderDeckImageBlob(source);
    const filename = (deckExportTitle(source.leader) || "deck").replace(/[^\w.-]+/g, "_").slice(0, 60) + ".png";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("Deck image exported.");
  } catch (err) {
    deckImageFailed(err, "export");
  } finally {
    done();
  }
}

// Put the deck image on the clipboard instead of downloading a PNG. Browsers only
// allow the copy while they're still handling the click, and drawing takes a moment,
// so the clipboard gets a promise of the picture straight away.
function copyDeckImage() {
  const source = deckImageSource();
  if (!source) return;
  if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === "undefined") {
    toast("This browser can't copy images — use Export/Import → Export as PNG instead.");
    return;
  }
  const done = busyButton(el.copyDeckImage, "Copying…");
  const picture = renderDeckImageBlob(source);
  picture.catch(() => {});   // reported below
  navigator.clipboard.write([new ClipboardItem({ "image/png": picture })])
    .then(() => toast("Deck image copied — paste it anywhere with Ctrl+V."))
    .catch(async err => deckImageFailed(await picture.then(() => err, drawErr => drawErr), "copy"))
    .finally(done);
}

// Simple centered word-wrap for the placeholder card name (canvas has no wrapping).
function wrapText(ctx, text, cx, cy, maxWidth, lineHeight) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  words.forEach(word => {
    const test = line ? line + " " + word : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
    else line = test;
  });
  if (line) lines.push(line);
  const startY = cy - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((ln, i) => ctx.fillText(ln, cx, startY + i * lineHeight));
}

// =========================================================================
// Proxy print — lay the deck out at TRUE physical card size on printer sheets
// and download a PDF you can print at 100% for real, correctly-sized proxies.
// Everything here is in millimetres (1 unit = 1 mm); a PDF carries absolute
// physical dimensions, so printed at "Actual size" each card comes out 63×88mm.
// =========================================================================

const PROXY_PAGES = {
  letter: { w: 215.9, h: 279.4, label: "Letter (8.5 × 11 in)" },
  a4:     { w: 210,   h: 297,   label: "A4 (210 × 297 mm)" },
  legal:  { w: 215.9, h: 355.6, label: "Legal (8.5 × 14 in)" }
};
const PROXY_CARD_SIZES = {
  standard: { w: 63,   h: 88,   label: "Standard (63 × 88 mm)" },
  small:    { w: 59,   h: 86,   label: "Small / JP (59 × 86 mm)" }
};

const proxySettings = {
  page: "letter",
  cardKey: "standard",
  cardW: 63,
  cardH: 88,
  cutMarks: true,
  cutColor: "#7CFC00",
  cutThickness: 0.265,
  rowGap: 0,
  colGap: 0,
  includeLeader: true
};

// The LIVE list of cards to print — one entry per physical copy. Seeded from the
// deck when the modal opens, then the user can remove individual copies (which
// only edits this run, never their saved deck). Preview + PDF both read this.
let proxyPrintCards = [];

// One card object per PHYSICAL card to print: leader once, then every deck card
// repeated by its quantity, in the deck's normal order.
function proxyCardList() {
  const list = [];
  const leader = getCard(state.leaderId);
  if (proxySettings.includeLeader && leader) list.push(leader);
  deckEntries().forEach(({ card, qty }) => {
    for (let i = 0; i < qty; i++) list.push(card);
  });
  return list;
}

// Grid geometry for the current page + card size + gaps, centred on the sheet.
function proxyLayout() {
  const page = PROXY_PAGES[proxySettings.page] || PROXY_PAGES.letter;
  const cw = Math.max(20, Number(proxySettings.cardW) || 63);
  const ch = Math.max(20, Number(proxySettings.cardH) || 88);
  const cg = Math.max(0, Number(proxySettings.colGap) || 0);
  const rg = Math.max(0, Number(proxySettings.rowGap) || 0);
  const cols = Math.max(1, Math.floor((page.w + cg) / (cw + cg)));
  const rows = Math.max(1, Math.floor((page.h + rg) / (ch + rg)));
  const perPage = cols * rows;
  const gridW = cols * cw + (cols - 1) * cg;
  const gridH = rows * ch + (rows - 1) * rg;
  const offX = (page.w - gridW) / 2;
  const offY = (page.h - gridH) / 2;
  return { page, cw, ch, cg, rg, cols, rows, perPage, offX, offY };
}

// Cache the resolved <img> per unique card so preview + PDF don't reload art.
const proxyImgCache = new Map();
async function ensureProxyImages(cards) {
  const uniq = [...new Set(cards.map(c => c.id))];
  await Promise.all(uniq.map(async id => {
    if (proxyImgCache.has(id)) return;
    const card = getCard(id) || cards.find(c => c.id === id);
    proxyImgCache.set(id, await loadCardImageForExport(card));
  }));
}

// Draw the cut grid: thin full-sheet lines along every card edge, so a guillotine
// or blade run gives exact 63×88 cards. `ctx` is already scaled to mm.
function drawProxyCutLines(ctx, L) {
  const xs = new Set(), ys = new Set();
  for (let c = 0; c < L.cols; c++) { const l = L.offX + c * (L.cw + L.cg); xs.add(+l.toFixed(3)); xs.add(+(l + L.cw).toFixed(3)); }
  for (let r = 0; r < L.rows; r++) { const t = L.offY + r * (L.ch + L.rg); ys.add(+t.toFixed(3)); ys.add(+(t + L.ch).toFixed(3)); }
  ctx.strokeStyle = proxySettings.cutColor;
  ctx.lineWidth = Math.max(0.05, Number(proxySettings.cutThickness) || 0.265);
  ctx.beginPath();
  xs.forEach(x => { ctx.moveTo(x, 0); ctx.lineTo(x, L.page.h); });
  ys.forEach(y => { ctx.moveTo(0, y); ctx.lineTo(L.page.w, y); });
  ctx.stroke();
}

// Render ONE page (0-indexed) of the proxy sheet to a canvas at mmScale px/mm.
function renderProxyPageCanvas(pageIndex, mmScale) {
  const L = proxyLayout();
  const cards = proxyPrintCards;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(L.page.w * mmScale);
  canvas.height = Math.round(L.page.h * mmScale);
  const ctx = canvas.getContext("2d");
  ctx.scale(mmScale, mmScale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, L.page.w, L.page.h);

  const start = pageIndex * L.perPage;
  const pageCards = cards.slice(start, start + L.perPage);
  pageCards.forEach((card, i) => {
    const col = i % L.cols, row = Math.floor(i / L.cols);
    const x = L.offX + col * (L.cw + L.cg);
    const y = L.offY + row * (L.ch + L.rg);
    const img = proxyImgCache.get(card.id);
    if (img) {
      drawImageCover(ctx, img, x, y, L.cw, L.ch);
    } else {
      ctx.fillStyle = "#e9edf2"; ctx.fillRect(x, y, L.cw, L.ch);
      ctx.fillStyle = "#333"; ctx.textAlign = "center";
      ctx.font = `600 ${Math.max(2, L.cw / 12)}px system-ui, sans-serif`;
      wrapText(ctx, card?.name || "Card", x + L.cw / 2, y + L.ch / 2, L.cw - 6, L.cw / 9);
    }
  });

  if (proxySettings.cutMarks) drawProxyCutLines(ctx, L);
  return canvas;
}

// jsPDF is only pulled in when you actually print (kept off the initial load).
let jsPdfPromise = null;
function loadJsPdf() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (jsPdfPromise) return jsPdfPromise;
  jsPdfPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    s.onload = () => (window.jspdf && window.jspdf.jsPDF) ? resolve(window.jspdf.jsPDF) : reject(new Error("jsPDF missing"));
    s.onerror = () => reject(new Error("Failed to load jsPDF"));
    document.head.appendChild(s);
  });
  return jsPdfPromise;
}

async function downloadProxyPdf(statusEl) {
  const cards = proxyPrintCards;
  if (!cards.length) { toast("Nothing to print — the card list is empty."); return; }
  const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };

  try {
    setStatus("Loading PDF engine…");
    const JsPDF = await loadJsPdf();
    setStatus("Loading card art…");
    await ensureProxyImages(cards);

    const L = proxyLayout();
    const totalPages = Math.max(1, Math.ceil(cards.length / L.perPage));
    const orientation = L.page.w > L.page.h ? "landscape" : "portrait";
    const doc = new JsPDF({ unit: "mm", format: [L.page.w, L.page.h], orientation });

    // ~300 DPI card bitmaps for crisp print without a gigantic file.
    const DPI = 300, mmScale = DPI / 25.4;
    for (let p = 0; p < totalPages; p++) {
      setStatus(`Rendering page ${p + 1} of ${totalPages}…`);
      if (p > 0) doc.addPage([L.page.w, L.page.h], orientation);
      const canvas = renderProxyPageCanvas(p, mmScale);
      let dataUrl;
      try { dataUrl = canvas.toDataURL("image/jpeg", 0.92); }
      catch (e) {
        toast("Print blocked: some card art is hotlinked from another site and can't be captured. Those cards would print blank.");
        setStatus("");
        return;
      }
      doc.addImage(dataUrl, "JPEG", 0, 0, L.page.w, L.page.h, undefined, "FAST");
    }

    const leader = getCard(state.leaderId);
    const filename = (deckExportTitle(leader) || "deck").replace(/[^\w.-]+/g, "_").slice(0, 60) + "_proxies.pdf";
    doc.save(filename);
    setStatus(`Done — ${cards.length} cards, ${totalPages} page${totalPages === 1 ? "" : "s"}. Print at 100% / "Actual size".`);
  } catch (err) {
    console.error("Proxy PDF failed:", err);
    toast("Couldn't build the print PDF — check your connection (the PDF engine loads from the web) and try again.");
    setStatus("");
  }
}

// Rebuild the print list from the current deck (undoes manual removals).
function resetProxyList() {
  proxyPrintCards = proxyCardList();
  refreshProxyPreview();
}

function removeProxyCard(index) {
  if (index >= 0 && index < proxyPrintCards.length) {
    proxyPrintCards.splice(index, 1);
    refreshProxyPreview();
  }
}

// Render EVERY card in the run as a scrollable grid, grouped into the pages they'll
// print on (so you see the page breaks), each with a ✕ to drop that copy.
function refreshProxyPreview() {
  const wrap = document.getElementById("proxyPreview");
  const info = document.getElementById("proxyPreviewInfo");
  if (!wrap) return;
  const cards = proxyPrintCards;
  const L = proxyLayout();
  const totalPages = Math.max(1, Math.ceil(cards.length / L.perPage));
  if (info) info.textContent = `${cards.length} card${cards.length === 1 ? "" : "s"} · ${L.cols}×${L.rows} per sheet · ${totalPages} page${totalPages === 1 ? "" : "s"}`;

  if (!cards.length) {
    wrap.innerHTML = `<div class="proxy-empty">Nothing to print. Use “Reset list” to restore your deck's cards.</div>`;
    return;
  }

  // Show the cut grid in the preview the same way it prints: the sheet background
  // shows through the gaps between cards, so the gaps ARE the cut lines. Off →
  // plain white paper with a hair of spacing.
  const cutOn = proxySettings.cutMarks;
  const linePx = cutOn ? Math.max(1, Math.round((Number(proxySettings.cutThickness) || 0.265) * 4)) : 3;
  const sheetBg = cutOn ? proxySettings.cutColor : "#ffffff";

  let html = "";
  for (let p = 0; p < totalPages; p++) {
    const start = p * L.perPage;
    const pageCards = cards.slice(start, start + L.perPage);
    html += `<div class="proxy-sheet-page">
      <div class="proxy-sheet-page-label">Page ${p + 1}</div>
      <div class="proxy-sheet-grid" style="grid-template-columns:repeat(${L.cols},minmax(0,1fr));background:${sheetBg};gap:${linePx}px;padding:${linePx}px;">`;
    // Fill the whole cols×rows grid so empty slots still show cut lines, like the PDF.
    for (let slot = 0; slot < L.perPage; slot++) {
      const card = pageCards[slot];
      if (!card) { html += `<div class="proxy-card-cell proxy-empty-cell"></div>`; continue; }
      const gi = start + slot;
      const isLeader = card.category === "leader";
      html += `<div class="proxy-card-cell${isLeader ? " is-leader" : ""}">
        ${cardVisual(card)}
        <button type="button" class="proxy-card-remove" data-index="${gi}" title="Remove this copy">✕</button>
        ${isLeader ? '<span class="proxy-card-tag">LEADER</span>' : ""}
      </div>`;
    }
    html += `</div></div>`;
  }
  wrap.innerHTML = html;
  observeLazyImages(wrap);
  wrap.querySelectorAll(".proxy-card-remove").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeProxyCard(Number(btn.getAttribute("data-index")));
    });
  });
}

function openPrintDeckModal() {
  if (state.cardsLoading) { toast("Cards are still loading — try again in a moment."); return; }
  const cards = proxyCardList();
  if (!cards.length) { toast("Build a deck first, then print."); return; }
  proxyPrintCards = cards.slice();   // fresh, editable copy for this run
  document.getElementById("proxyPrintOverlay")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "proxyPrintOverlay";
  overlay.className = "proxy-print-overlay";

  const pageOpts = Object.entries(PROXY_PAGES).map(([k, v]) => `<option value="${k}" ${k === proxySettings.page ? "selected" : ""}>${v.label}</option>`).join("");
  const cardOpts = Object.entries(PROXY_CARD_SIZES).map(([k, v]) => `<option value="${k}" ${k === proxySettings.cardKey ? "selected" : ""}>${v.label}</option>`).join("") + `<option value="custom" ${proxySettings.cardKey === "custom" ? "selected" : ""}>Custom…</option>`;

  overlay.innerHTML = `
    <div class="proxy-print-modal">
      <div class="proxy-print-head">
        <strong>Print Deck — Proxy Sheets</strong>
        <button type="button" class="proxy-x" id="proxyClose" aria-label="Close">✕</button>
      </div>
      <div class="proxy-print-body">
        <div class="proxy-settings">
          <label>Page size
            <select id="proxyPage">${pageOpts}</select>
          </label>
          <label>Card size
            <select id="proxyCardSize">${cardOpts}</select>
          </label>
          <div class="proxy-custom-row" id="proxyCustomRow" ${proxySettings.cardKey === "custom" ? "" : "hidden"}>
            <label>W (mm)<input type="number" id="proxyCardW" min="20" max="120" step="0.1" value="${proxySettings.cardW}"></label>
            <label>H (mm)<input type="number" id="proxyCardH" min="20" max="160" step="0.1" value="${proxySettings.cardH}"></label>
          </div>
          <div class="proxy-row2">
            <label>Row gap (mm)<input type="number" id="proxyRowGap" min="0" max="30" step="0.5" value="${proxySettings.rowGap}"></label>
            <label>Col gap (mm)<input type="number" id="proxyColGap" min="0" max="30" step="0.5" value="${proxySettings.colGap}"></label>
          </div>
          <label class="proxy-check"><input type="checkbox" id="proxyLeader" ${proxySettings.includeLeader ? "checked" : ""}> Include leader</label>
          <label class="proxy-check"><input type="checkbox" id="proxyCut" ${proxySettings.cutMarks ? "checked" : ""}> Cut lines</label>
          <div class="proxy-row2">
            <label>Line color<input type="color" id="proxyCutColor" value="${proxySettings.cutColor}"></label>
            <label>Thickness (mm)<input type="number" id="proxyCutThick" min="0.05" max="2" step="0.05" value="${proxySettings.cutThickness}"></label>
          </div>
          <button type="button" class="red-button proxy-download" id="proxyDownload">⬇ Download PDF</button>
          <div class="proxy-status" id="proxyStatus"></div>
          <p class="proxy-hint">Print the PDF at <strong>100% / “Actual size”</strong> (no “fit to page”) so cards come out exactly ${proxySettings.cardW}×${proxySettings.cardH} mm.</p>
        </div>
        <div class="proxy-preview-col">
          <div class="proxy-preview-top">
            <div class="proxy-preview-info" id="proxyPreviewInfo"></div>
            <button type="button" class="ghost proxy-reset" id="proxyReset">↺ Reset list</button>
          </div>
          <div class="proxy-preview-hint">Scroll to see every card · click ✕ on a card to remove that copy (your saved deck isn't changed).</div>
          <div class="proxy-preview" id="proxyPreview"></div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.querySelector("#proxyClose").addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

  const applyCardSize = () => {
    if (proxySettings.cardKey !== "custom") {
      const cs = PROXY_CARD_SIZES[proxySettings.cardKey] || PROXY_CARD_SIZES.standard;
      proxySettings.cardW = cs.w; proxySettings.cardH = cs.h;
    }
  };

  overlay.querySelector("#proxyPage").addEventListener("change", (e) => { proxySettings.page = e.target.value; refreshProxyPreview(); });
  overlay.querySelector("#proxyCardSize").addEventListener("change", (e) => {
    proxySettings.cardKey = e.target.value;
    overlay.querySelector("#proxyCustomRow").hidden = proxySettings.cardKey !== "custom";
    applyCardSize();
    overlay.querySelector("#proxyCardW").value = proxySettings.cardW;
    overlay.querySelector("#proxyCardH").value = proxySettings.cardH;
    refreshProxyPreview();
  });
  overlay.querySelector("#proxyCardW").addEventListener("input", (e) => { proxySettings.cardW = Number(e.target.value) || proxySettings.cardW; refreshProxyPreview(); });
  overlay.querySelector("#proxyCardH").addEventListener("input", (e) => { proxySettings.cardH = Number(e.target.value) || proxySettings.cardH; refreshProxyPreview(); });
  overlay.querySelector("#proxyRowGap").addEventListener("input", (e) => { proxySettings.rowGap = Number(e.target.value) || 0; refreshProxyPreview(); });
  overlay.querySelector("#proxyColGap").addEventListener("input", (e) => { proxySettings.colGap = Number(e.target.value) || 0; refreshProxyPreview(); });
  overlay.querySelector("#proxyLeader").addEventListener("change", (e) => { proxySettings.includeLeader = e.target.checked; resetProxyList(); });
  overlay.querySelector("#proxyReset").addEventListener("click", resetProxyList);
  overlay.querySelector("#proxyCut").addEventListener("change", (e) => { proxySettings.cutMarks = e.target.checked; refreshProxyPreview(); });
  overlay.querySelector("#proxyCutColor").addEventListener("input", (e) => { proxySettings.cutColor = e.target.value; refreshProxyPreview(); });
  overlay.querySelector("#proxyCutThick").addEventListener("input", (e) => { proxySettings.cutThickness = Number(e.target.value) || 0.265; refreshProxyPreview(); });
  overlay.querySelector("#proxyDownload").addEventListener("click", () => downloadProxyPdf(overlay.querySelector("#proxyStatus")));

  applyCardSize();
  refreshProxyPreview();
}

async function copyDeckShareText() {
  const text = el.deckShareText?.value || "";
  try {
    await navigator.clipboard.writeText(text);
    toast("Decklist copied");
  } catch {
    // Clipboard API can be blocked; the text is already selected to copy manually.
    el.deckShareText?.select();
    toast("Press Ctrl+C to copy");
  }
}

function loadNamedDeck(index) {
  const deck = savedDecks()[index];
  if (!deck) return;
  state.deckName = deck.name;
  state.leaderId = deck.leaderId || "";
  state.dualLeader = Boolean(deck.dualLeader);
  state.leaderId2 = deck.leaderId2 || "";
  state.unrestricted = Boolean(deck.unrestricted);
  state.deck = deck.deck || {};
  state.tokens = Array.isArray(deck.tokens) ? deck.tokens : [];
  state.startingCards = Array.isArray(deck.startingCards) ? deck.startingCards : [];
  el.deckName.value = state.deckName;
  saveDeck(false);
  el.savedDecksPanel.hidden = true;
  toast(`${deck.name} loaded`);
}

function deleteNamedDeck(index) {
  const decks = savedDecks();
  const deck = decks[index];
  if (!deck) return;
  const name = deck.name || `Deck ${index + 1}`;
  if (!window.confirm(`Delete saved deck "${name}"?`)) return;
  decks.splice(index, 1);
  localStorage.setItem(SAVED_DECKS_KEY, JSON.stringify(decks));
  rememberDeletedDeck(SAVED_DECKS_KEY, deck.name);
  if (deckFolderData().assign[deck.name]) moveDeckToFolder(deck.name, "");   // tidy its folder entry
  syncPush(SAVED_DECKS_KEY);
  renderSavedDecks();
  toast(`${name} deleted`);
}

function showView(view) {
  state.activeView = view;
  el.viewPanels.forEach(panel => panel.classList.toggle("active", panel.dataset.viewPanel === view));
  el.navTabs.forEach(button => button.classList.toggle("active", button.dataset.view === view));
  if (view === "builder") queueDeckTableResize();
  if (view === "hotkeys") renderHotkeys();
  if (view === "multiplayer") openMultiplayerTab();
  if (view === "tournaments") openTournamentsTab();
  if (view === "players") openPlayersTab();
}

// Players is a tab too (profiles, friends, ranked ladder - js/pages/playersTab.js).
let playersTabModule = null;
let playersTabLoading = false;
function openPlayersTab() {
  if (playersTabModule) { playersTabModule.show(); return; }
  if (playersTabLoading) return;
  playersTabLoading = true;
  import("./js/pages/playersTab.js?v=5")
    .then(mod => {
      playersTabModule = mod;
      if (state.activeView === "players") mod.show();
    })
    .catch(error => {
      playersTabLoading = false;
      const rootEl = document.getElementById("plRoot");
      if (rootEl) rootEl.innerHTML = `<p class="pl-loading">Players couldn't load (${escapeHtml(error.message)}). Check your connection and refresh.</p>`;
    });
}

// Shared by the Multiplayer, Tournaments and Players tabs and the alerts:
// - ccShowView(view): switch tab
// - ccEnterRoom(code, slot): straight into a room I already have a seat in
// - ccJoinRoom(code): join someone's room (a friend's invite)
// - ccCardArt(number): a card's picture (leader art on profiles)
window.ccShowView = (view) => showView(view);
window.ccEnterRoom = (code, slot) => {
  try {
    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("view", "multiplayer");
    url.searchParams.set("room", code);
    url.searchParams.set("slot", slot);
    history.replaceState(null, "", url.toString());
  } catch { /* the room still opens */ }
  showView("multiplayer");
  if (multiplayerTabModule && multiplayerTabModule.enterRoom) multiplayerTabModule.enterRoom(code, slot);
};
window.ccJoinRoom = (code) => {
  try {
    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("view", "multiplayer");
    url.searchParams.set("join", code);
    history.replaceState(null, "", url.toString());
  } catch { /* still joins */ }
  showView("multiplayer");
  if (multiplayerTabModule && multiplayerTabModule.joinFromOutside) multiplayerTabModule.joinFromOutside(code);
};
window.ccCardArt = async (key) => {
  const card = getCardByKey(key) || getCard(key) || state.cards.find(c => c.cardNumber === key);
  return card ? resolveCardImageUrl(card) : "";
};

// Tournament alerts (corner pop-ups and the bell) open a tournament on this page,
// without a reload: the Tournaments tab, on that tournament (or the organiser's
// match list when there's a winner to pick).
window.ccOpenTournament = (tid, manage = "") => {
  try {
    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("view", "tournaments");
    if (tid) url.searchParams.set("t", tid);
    if (manage) url.searchParams.set("manage", manage);
    history.replaceState(null, "", url.toString());
  } catch { /* still opens */ }
  showView("tournaments");
  if (tournamentsTabModule && tournamentsTabModule.openTournament) tournamentsTabModule.openTournament(tid, manage);
};

// Tournaments is a tab on this page too (it used to be html/tournaments.html).
// Its code is fetched the first time the tab opens. window.ccTnHost lets it open
// a match room in the Multiplayer tab and a winning deck in the Deck Builder.
let tournamentsTabModule = null;
let tournamentsTabLoading = false;
function openTournamentsTab() {
  if (tournamentsTabModule) { tournamentsTabModule.show(); return; }
  if (tournamentsTabLoading) return;
  tournamentsTabLoading = true;
  window.ccTnHost = {
    showView,
    // Straight into a tournament match's room (no page load).
    enterRoom(code, slot) { window.ccEnterRoom(code, slot); },
    // A published top deck -> the Deck Builder, as an unsaved deck the player can
    // look at and save. deck = { name, leaderKey, leaderKey2?, deckText }.
    openDeckInBuilder(deck) {
      return openDeckFromTournament(deck);
    }
  };
  import("./js/pages/tournaments.js?v=tab-7")
    .then(mod => {
      tournamentsTabModule = mod;
      if (state.activeView === "tournaments") mod.show();
    })
    .catch(error => {
      tournamentsTabLoading = false;
      const list = document.getElementById("tnList");
      if (list) list.innerHTML = `<div class="tn-empty">Tournaments couldn't load (${escapeHtml(error.message)}). Check your connection and refresh.</div>`;
    });
}

// Multiplayer is a tab on this page (it used to be a separate page, which is
// why opening it reloaded everything). Its code is only fetched the first time
// the tab opens; window.ccMpHost hands it the card pool and art helpers.
let multiplayerTabModule = null;
let multiplayerTabLoading = false;
function openMultiplayerTab() {
  if (multiplayerTabModule) { multiplayerTabModule.show(); return; }
  if (multiplayerTabLoading) return;
  multiplayerTabLoading = true;
  window.ccMpHost = {
    state,
    getCard,
    cardVisual,
    cardArtList,
    observeLazyImages,
    showView,
    // Collections that have something to open in a pack (for Draft Battle).
    collections() {
      const counts = {};
      state.cards.forEach(card => {
        if (card && card.collection && card.category !== "leader" && !card.donCard) {
          counts[card.collection] = (counts[card.collection] || 0) + 1;
        }
      });
      const seen = new Set();
      return [...CARD_COLLECTIONS, ...customCollections]
        .filter(c => c && c.slug && c.slug !== "all-access" && counts[c.slug] && !seen.has(c.slug) && seen.add(c.slug))
        .map(c => ({ slug: c.slug, name: c.name || c.slug, count: counts[c.slug] }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
  };
  import("./js/pages/multiplayerTab.js?v=mpx-18")
    .then(mod => {
      multiplayerTabModule = mod;
      if (state.activeView === "multiplayer") mod.show();
    })
    .catch(error => {
      multiplayerTabLoading = false;
      const rootEl = document.getElementById("mpxRoot");
      if (rootEl) rootEl.innerHTML = `<p class="mpx-error">Multiplayer couldn't load (${escapeHtml(error.message)}). Check your connection and refresh.</p>`;
    });
}

function cardsByCategory(category) {
  return state.cards.filter(card => card.category === category);
}

function getCard(id) {
  return state.cards.find(card => card.id === id);
}

// ── Decks pointing at a card's OLD id ─────────────────────────────────────
// A deck is a map of card id -> copies. The card can still be in the library
// under a different id than the deck remembers:
//   - it was imported from Untap long ago (id = the Untap uuid) and later
//     re-saved or re-imported, which made its id the card number
//   - its number was changed
// Find the card such a key meant. Returns null unless exactly one card fits.
function cardForFormerId(id, collections) {
  const key = String(id || "").trim();
  if (!key) return null;
  const one = (list) => {
    if (list.length === 1) return list[0];
    if (list.length > 1 && collections && collections.size) {
      const same = list.filter(card => collections.has(card.collection));
      if (same.length === 1) return same[0];
    }
    return null;
  };
  const lower = key.toLowerCase();
  // The card's number rather than its id.
  let found = one(state.cards.filter(card => String(card.cardNumber) === key));
  // The Untap uuid the card was imported with.
  if (!found) found = one(state.cards.filter(card => card.untapId && String(card.untapId).toLowerCase() === lower));
  // An id the card remembers having.
  if (!found) found = one(state.cards.filter(card => card.formerIds && card.formerIds.includes(key)));
  // An Untap uuid whose card lost it: imported numbers are "<set>-<first five
  // hex digits of the uuid>" (makeUntapCardNumber), e.g. 12271abc-... -> JBA100-12271.
  if (!found && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
    const tail = key.replace(/[^a-fA-F0-9]/g, "").slice(0, 5).toUpperCase();
    const pattern = new RegExp("^[A-Z0-9]{1,6}-" + tail + "$");
    found = one(state.cards.filter(card => !card.untapId && pattern.test(String(card.cardNumber))));
  }
  return found || null;
}

// Point one deck ({ leaderId, leaderId2, deck, tokens, startingCards }) at the
// current ids of its cards. Returns how many card entries were reconnected.
function repairDeckCardIds(deck) {
  if (!deck || typeof deck !== "object") return 0;
  const ids = new Set([deck.leaderId, deck.leaderId2, ...Object.keys(deck.deck || {}),
    ...(Array.isArray(deck.tokens) ? deck.tokens : []),
    ...(Array.isArray(deck.startingCards) ? deck.startingCards.map(entry => entry && entry.id) : [])
  ].filter(Boolean).map(String));
  const missing = [...ids].filter(id => !getCard(id));
  if (!missing.length) return 0;
  // Which collections the rest of the deck comes from - breaks a tie between two
  // cards that would both fit.
  const collections = new Set([...ids].map(id => getCard(id)).filter(Boolean).map(card => card.collection));
  const moved = new Map();
  missing.forEach(id => {
    const card = cardForFormerId(id, collections);
    if (card && card.id !== id) moved.set(id, card.id);
  });
  if (!moved.size) return 0;

  const next = (id) => moved.get(String(id)) || id;
  if (deck.leaderId) deck.leaderId = next(deck.leaderId);
  if (deck.leaderId2) deck.leaderId2 = next(deck.leaderId2);
  if (deck.deck && typeof deck.deck === "object") {
    const fixed = {};
    Object.entries(deck.deck).forEach(([id, qty]) => { fixed[next(id)] = (fixed[next(id)] || 0) + Number(qty || 0); });
    deck.deck = fixed;
  }
  if (Array.isArray(deck.tokens)) deck.tokens = [...new Set(deck.tokens.map(next))];
  if (Array.isArray(deck.startingCards)) {
    deck.startingCards = deck.startingCards.map(entry => (entry && entry.id ? { ...entry, id: next(entry.id) } : entry));
  }
  return moved.size;
}

// Run once the whole card pool is in (never while it is still downloading - a
// card that just hasn't arrived yet is not a card that changed id). Fixes the
// deck being built and every saved deck, and tells the player.
function repairAllDeckCardIds() {
  let cards = 0, decks = 0;
  try {
    const draft = { leaderId: state.leaderId, leaderId2: state.leaderId2, deck: state.deck, tokens: state.tokens, startingCards: state.startingCards };
    const fixedDraft = repairDeckCardIds(draft);
    if (fixedDraft) {
      state.leaderId = draft.leaderId || "";
      state.leaderId2 = draft.leaderId2 || "";
      state.deck = draft.deck;
      state.tokens = draft.tokens;
      state.startingCards = draft.startingCards;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        leaderId: state.leaderId, dualLeader: state.dualLeader, leaderId2: state.leaderId2,
        deck: state.deck, tokens: state.tokens, startingCards: state.startingCards, deckName: state.deckName
      }));
      syncPush(STORAGE_KEY);
      cards += fixedDraft;
    }
    const saved = savedDecks();
    let changed = false;
    if (Array.isArray(saved)) {
      saved.forEach(deck => {
        const fixed = repairDeckCardIds(deck);
        if (!fixed) return;
        // Newer than the copy in the account, so the sync keeps this one.
        deck.savedAt = new Date().toISOString();
        cards += fixed;
        decks += 1;
        changed = true;
      });
    }
    if (changed) {
      localStorage.setItem(SAVED_DECKS_KEY, JSON.stringify(saved));
      syncPush(SAVED_DECKS_KEY);
    }
  } catch (error) {
    console.warn("Could not reconnect deck cards:", error);
  }
  if (cards) {
    try { renderSavedDecks(); } catch (_) {}
    const where = decks ? " in " + decks + " saved deck" + (decks === 1 ? "" : "s") : " in your deck";
    toast("Reconnected " + cards + " re-uploaded card" + (cards === 1 ? "" : "s") + where);
  }
  return cards;
}

// Resolve a card by its UNIQUE key (number + collection, via projectCardKey).
// The same cardNumber can exist in several collections, so plain getCard(id)
// (which matches on number alone) can return a DIFFERENT card than the one you
// meant - that's what made the deck builder show the wrong card on hover/zoom.
// Falls back to a bare-id match so old callers/data still resolve.
function getCardByKey(key) {
  if (!key) return undefined;
  return state.cards.find(card => projectCardKey(card) === key)
      || state.cards.find(card => card.id === key);
}

// Whether the signed-in account may edit cards in a collection even when it
// doesn't own them: they're the collection's owner, or their username is in the
// collection's editors list (set by the owner in the collection editor). Used to
// let, e.g., Body_Chewer edit the cards inside Doomedtoxic's collections.
function getCollectionRecord(slug) {
  return CARD_COLLECTIONS.find(c => c.slug === slug)
    || customCollections.find(c => c.slug === slug) || null;
}

function ownAccountUid() {
  return (window.ccAccount && window.ccAccount.uid && window.ccAccount.uid()) || "";
}
function ownAccountUsername() {
  return String((window.ccAccount && window.ccAccount.username) || "").trim().toLowerCase();
}

// The signed-in account is the collection's OWNER.
function isCollectionOwner(slug) {
  const rec = getCollectionRecord(slug);
  const uid = ownAccountUid();
  return !!(rec && uid && rec.ownerUid && rec.ownerUid === uid);
}

// The account may edit the collection's CARDS: owner (uid), a co-owner, or a
// listed editor (both matched by username).
function isCollectionEditor(slug) {
  const rec = getCollectionRecord(slug);
  if (!rec) return false;
  if (isCollectionOwner(slug)) return true;
  const uname = ownAccountUsername();
  if (!uname) return false;
  const editors = Array.isArray(rec.editors) ? rec.editors.map(e => String(e).toLowerCase()) : [];
  const coOwners = Array.isArray(rec.coOwners) ? rec.coOwners.map(e => String(e).toLowerCase()) : [];
  return editors.includes(uname) || coOwners.includes(uname);
}

// Who may open the Edit-collection dialog and change its owner/editors/co-owners:
// the owner and the admin. (Creating a brand-new collection is always allowed —
// the creator becomes the owner.)
function canManageCollectionSettings(existing) {
  if (!existing) return true;
  return isAdminAccount() || isCollectionOwner(existing.slug);
}

// Whether the signed-in account may EDIT or DELETE a given card, honoring
// collection-level permissions. A collection becomes "restricted" once it has an
// owner or a non-empty editors list; then ONLY the admin, the collection owner,
// or a listed editor may touch ANY card in it — even ownerless/legacy cards.
// Unrestricted collections keep the card-level rule: your own cards, or an
// ownerless (pre-accounts) card that anyone may still fix.
function canManageCollectionCard(card) {
  if (isAdminAccount()) return true;
  const rec = getCollectionRecord(card?.collection);
  const restricted = rec && (rec.ownerUid
    || (Array.isArray(rec.editors) && rec.editors.length)
    || (Array.isArray(rec.coOwners) && rec.coOwners.length));
  if (restricted) return isCollectionEditor(card?.collection);
  const owner = card?.ownerUid || "";
  if (!owner) return true; // legacy/ownerless card in an unrestricted collection
  return owner === ownAccountUid();
}

// Whether the signed-in account may ADD cards to a collection (the database
// enforces the same rule). Once a collection has an owner or editors, only the
// admin, its owner, co-owners and editors can; collections nobody owns stay open.
function canAddToCollection(slug) {
  const key = String(slug || "").trim();
  if (!key) return false;
  if (isAdminAccount()) return true;
  const rec = getCollectionRecord(key);
  const restricted = rec && (rec.ownerUid
    || (Array.isArray(rec.editors) && rec.editors.length)
    || (Array.isArray(rec.coOwners) && rec.coOwners.length));
  return restricted ? isCollectionEditor(key) : true;
}

// <option>s for a "which collection" picker: only the ones this account can add
// cards to, led by "Choose a collection…" when `current` isn't one of them.
function addableCollectionOptions(current) {
  const options = CARD_COLLECTIONS
    .filter(entry => canAddToCollection(entry.slug))
    .map(entry => `<option value="${escapeAttr(entry.slug)}">${escapeHtml(entry.name)}</option>`)
    .join("");
  return (current && canAddToCollection(current) ? "" : `<option value="">Choose a collection…</option>`) + options;
}

function deckMainCount() {
  return Object.values(state.deck).reduce((sum, qty) => sum + qty, 0);
}

// Deck list ordering: group by card type (characters, then events, then
// stages), and within each group sort by cost ascending. Tokens render after
// all of these (see renderBuilder), so the full visible order is
// characters -> events -> stages -> tokens, each cheapest-first.
const DECK_CATEGORY_ORDER = { character: 0, event: 1, stage: 2 };

function deckSortComparator(a, b) {
  const catA = DECK_CATEGORY_ORDER[a.category] ?? 3;
  const catB = DECK_CATEGORY_ORDER[b.category] ?? 3;
  if (catA !== catB) return catA - catB;
  const costDiff = Number(a.cost || 0) - Number(b.cost || 0);
  return costDiff || String(a.name || "").localeCompare(String(b.name || ""));
}

function deckEntries() {
  return Object.entries(state.deck)
    .map(([id, qty]) => ({ card: getCard(id), qty }))
    .filter(entry => entry.card)
    .sort((a, b) => deckSortComparator(a.card, b.card));
}

// Standard OPTCG limit, used when a card doesn't specify its own.
const DEFAULT_COPY_LIMIT = 4;

// How many copies of a card a deck may hold. Cards carry `copyLimit`, where 0
// means unlimited; anything missing or invalid falls back to the standard 4, so
// cards made before this option existed keep working.
function cardCopyLimit(card) {
  const limit = Number(card?.copyLimit);
  if (limit === 0) return Infinity;
  return Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_COPY_LIMIT;
}

function addToDeck(id) {
  const card = getCard(id);
  if (!card) return;

  if (card.category === "leader") {
    if (state.dualLeader) {
      if (id === state.leaderId || id === state.leaderId2) {
        toast(`${card.name} is already a leader`);
        return;
      }
      // Fill leader 1 first, then leader 2; once both are set, replace #2.
      if (!state.leaderId) { state.leaderId = id; toast(`${card.name} set as leader 1`); }
      else { state.leaderId2 = id; toast(`${card.name} set as leader 2`); }
      pruneDeckForLeader();
      saveDeck(false);
      return;
    }
    state.leaderId = id;
    pruneDeckForLeader();
    saveDeck(false);
    toast(`${card.name} set as leader`);
    return;
  }

  if (!state.leaderId) {
    toast("Pick a leader first");
    return;
  }

  // Tokens are a type list, not deck contents: unlimited types, no copy limit,
  // and never counted against the 50. Adding one just makes it available in game.
  if (card.category === "token") {
    if (state.tokens.includes(id)) {
      toast(`${card.name} is already available`);
      return;
    }
    state.tokens.push(id);
    saveDeck(false);
    toast(`${card.name} added to tokens`);
    return;
  }

  if (!canCardJoinLeader(card)) {
    toast("That card does not match your leader colors");
    return;
  }

  if (deckMainCount() >= deckSizeCap()) {
    toast("Main deck is already at 50 cards");
    return;
  }

  const current = state.deck[id] || 0;
  const limit = cardCopyLimit(card);
  if (current >= limit) {
    toast(`Copy limit reached (${limit} max)`);
    return;
  }

  state.deck[id] = current + 1;
  saveDeck(false);
}

function addFourToDeck(id) {
  const card = getCard(id);
  if (!card) return;
  // A token type is either available or not - there are no copies to stack up.
  if (card.category === "leader" || card.category === "token") {
    addToDeck(id);
    return;
  }
  if (!state.leaderId) {
    toast("Pick a leader first");
    return;
  }
  if (!canCardJoinLeader(card)) {
    toast("That card does not match your leader colors");
    return;
  }
  // "Add a playset" - fills up to this card's own limit, not a hardcoded 4.
  // Unlimited cards stop at the 50-card deck cap rather than running forever.
  const limit = cardCopyLimit(card);
  let added = 0;
  while ((state.deck[id] || 0) < limit && deckMainCount() < deckSizeCap()) {
    state.deck[id] = (state.deck[id] || 0) + 1;
    added += 1;
  }
  saveDeck(false);
  toast(added ? `Added ${added} ${card.name}` : "Could not add more copies");
}

// The combined colour pool of the active leader(s). In Dual Leader format this is
// the UNION of both leaders' colours; otherwise just the one leader's colours.
function activeLeaderColorSet() {
  const set = new Set();
  (getCard(state.leaderId)?.colors || []).forEach(c => set.add(c));
  if (state.dualLeader) (getCard(state.leaderId2)?.colors || []).forEach(c => set.add(c));
  return set;
}
// Either active leader is the omni/rainbow leader (plays every colour).
function anyLeaderOmni() {
  return Boolean(getCard(state.leaderId)?.omniLeader
    || (state.dualLeader && getCard(state.leaderId2)?.omniLeader));
}

// No colour rule at all: the deck is Unrestricted, or a leader is the omni leader.
function colorsUnrestricted() {
  return Boolean(state.unrestricted) || anyLeaderOmni();
}

function canCardJoinLeader(card) {
  if (!getCard(state.leaderId)) return false;
  if (colorsUnrestricted()) return true;
  const leaderColors = activeLeaderColorSet();
  return card.colors?.some(color => leaderColors.has(color));
}

function pruneDeckForLeader() {
  Object.keys(state.deck).forEach(id => {
    const card = getCard(id);
    if (!card || !canCardJoinLeader(card)) delete state.deck[id];
  });
}

function removeFromDeck(id) {
  // Tokens live in their own list and are removed as a whole type.
  if (state.tokens.includes(id)) {
    state.tokens = state.tokens.filter(tokenId => tokenId !== id);
    saveDeck(false);
    return;
  }
  if (!state.deck[id]) return;
  state.deck[id] -= 1;
  if (state.deck[id] <= 0) delete state.deck[id];
  saveDeck(false);
}

function clearDeck() {
  state.deck = {};
  state.tokens = [];
  state.leaderId = "";
  state.leaderId2 = "";
  state.startingCards = [];
  state.game = null;
  saveDeck(false);
}

// ── Starting cards (start already in play) ───────────────────────────────────
// The zones a card can be placed in at match start, with how many cards TOTAL
// may start in each (stage holds one, the character field five; the piles - hand,
// life, trash and the token zone - are unbounded). "Deck" isn't listed - it's the default (no entry).
const START_ZONES = [
  { key: "characters", label: "Character Field", cap: 5 },
  { key: "stage",      label: "Stage",           cap: 1 },
  { key: "hand",       label: "Hand",            cap: Infinity },
  { key: "life",       label: "Life",            cap: Infinity },
  { key: "trash",      label: "Trash",           cap: Infinity },
  { key: "tokens",     label: "Token Zone",      cap: Infinity }
];
const START_ZONE_LABEL = Object.fromEntries(START_ZONES.map(z => [z.key, z.label]));

function startingEntriesFor(id) {
  return state.startingCards.filter(e => e.id === id);
}
function startingCountFor(id) {
  return startingEntriesFor(id).length;
}
function startingZoneUsed(zone) {
  return state.startingCards.filter(e => e.zone === zone).length;
}
// A short "1 Stage · 2 Trash" summary of where this card's copies start.
function startingSummaryFor(id) {
  const byZone = {};
  startingEntriesFor(id).forEach(e => { byZone[e.zone] = (byZone[e.zone] || 0) + 1; });
  return START_ZONES
    .filter(z => byZone[z.key])
    .map(z => `${byZone[z.key]} ${z.label}`)
    .join(" · ");
}

function addStartingCard(id, zone) {
  const zoneDef = START_ZONES.find(z => z.key === zone);
  if (!zoneDef) return;
  // Can't start more copies than the deck holds.
  if (startingCountFor(id) >= (state.deck[id] || 0)) {
    toast(`Only ${state.deck[id] || 0} in the deck`);
    return;
  }
  // Respect the per-zone board limit (stage 1, character field 5).
  if (startingZoneUsed(zone) >= zoneDef.cap) {
    toast(`${zoneDef.label} is full`);
    return;
  }
  state.startingCards.push({ id, zone });
  saveDeck(false);
  syncStartersToSavedDeck();
}
function removeStartingCard(id, zone) {
  const i = state.startingCards.findIndex(e => e.id === id && e.zone === zone);
  if (i !== -1) { state.startingCards.splice(i, 1); saveDeck(false); syncStartersToSavedDeck(); }
}
function clearStartingFor(id) {
  const before = state.startingCards.length;
  state.startingCards = state.startingCards.filter(e => e.id !== id);
  if (state.startingCards.length !== before) { saveDeck(false); syncStartersToSavedDeck(); }
}

// Games (multiplayer lobby, practice board) only ever read SAVED decks, never the
// working draft - so a start-in-play change made after the deck was last saved
// never reached a match ("start in play sometimes doesn't work"). When the draft
// is the same deck as the saved copy with this name (same leader and card list),
// carry just the starters across. If the card list was edited too, leave the
// saved copy alone - that's what the Save button is for - and say so.
function syncStartersToSavedDeck() {
  const name = state.deckName || el.deckName.value.trim();
  if (!name) return;
  const decks = savedDecks();
  const i = decks.findIndex(deck => deck.name === name);
  if (i === -1) return;

  const saved = decks[i];
  const sameDeck = (saved.leaderId || "") === (state.leaderId || "")
    && Boolean(saved.dualLeader) === Boolean(state.dualLeader)
    && Boolean(saved.unrestricted) === Boolean(state.unrestricted)
    && (saved.leaderId2 || "") === (state.leaderId2 || "")
    && deckSnapshotCount(saved.deck) === deckSnapshotCount(state.deck)
    && Object.keys(state.deck).every(id => (saved.deck?.[id] || 0) === state.deck[id]);

  if (!sameDeck) {
    toast(`Press Save to use this in games - "${name}" was changed since you saved it`);
    return;
  }
  saved.startingCards = state.startingCards.map(e => ({ ...e }));
  // Newer timestamp, or the account sync (newest copy of a deck wins) would put
  // the old copy from the cloud back over this change.
  saved.savedAt = new Date().toISOString();
  try {
    localStorage.setItem(SAVED_DECKS_KEY, JSON.stringify(decks));
    syncPush(SAVED_DECKS_KEY);
  } catch (e) {
    toast("Storage is full - couldn't update the saved deck's start-in-play cards");
  }
}
// Drop any starting-card entries whose card is no longer in the deck, or that
// now exceed the deck's copy count (e.g. after removing copies). Called from
// saveDeck so it can never persist an impossible placement.
function reconcileStartingCards() {
  let changed = false;
  // Prune entries for cards no longer present.
  const kept = state.startingCards.filter(e => (state.deck[e.id] || 0) > 0);
  if (kept.length !== state.startingCards.length) { state.startingCards = kept; changed = true; }
  // Trim per-card counts down to the available copies.
  const seen = {};
  state.startingCards = state.startingCards.filter(e => {
    seen[e.id] = (seen[e.id] || 0) + 1;
    if (seen[e.id] > (state.deck[e.id] || 0)) { changed = true; return false; }
    return true;
  });
  return changed;
}

function autoFillDeck() {
  if (!state.leaderId) {
    const firstLeader = cardsByCategory("leader")[0];
    if (firstLeader) state.leaderId = firstLeader.id;
  }

  const leader = getCard(state.leaderId);
  if (!leader) {
    toast("No leader available yet");
    return;
  }

  state.deck = {};
  const leaderColors = activeLeaderColorSet();
  const omni = colorsUnrestricted();
  const candidates = state.cards
    .filter(card => card.category !== "leader")
    .filter(card => omni || card.colors.some(color => leaderColors.has(color)))
    .sort((a, b) => Number(a.cost || 0) - Number(b.cost || 0));

  for (const card of candidates) {
    const limit = cardCopyLimit(card);
    while ((state.deck[card.id] || 0) < limit && deckMainCount() < 50) {
      state.deck[card.id] = (state.deck[card.id] || 0) + 1;
    }
    if (deckMainCount() >= 50) break;
  }

  saveDeck(false);
  toast("Deck auto-filled");
}

function filteredCards() {
  const query = el.searchInput.value.trim();
  const category = el.categoryFilter.value;
  // Several colours can be picked (v301): a card shows if it has ANY of them.
  const colors = (el.colorFilter.value || "").split(",").filter(Boolean);
  const leader = getCard(state.leaderId);
  // In Dual Leader format the pool is the UNION of both leaders' colours.
  const leaderColors = activeLeaderColorSet();
  const leadersReady = leader && (!state.dualLeader || getCard(state.leaderId2));

  // Does the open collection contain any leaders? Leader-first browsing only
  // makes sense when it does - a set with no leaders must still show its cards.
  const collectionHasLeader = state.activeCollection
    ? state.cards.some(card =>
        (card.collection || COLLECTION_DEFAULT) === state.activeCollection &&
        card.category === "leader")
    : false;

  // The all-access view merges EVERY collection into one grid (opened from the
  // omni leader's tile). The collection gate is lifted there.
  const inAllAccess = state.activeCollection === ALL_ACCESS_COLLECTION;

  return state.cards.filter(card => {
    // DON!! cards live in their own screen and must never appear in the normal
    // deck-building pool.
    if (card.donCard) return false;

    if (inAllAccess) {
      // Show cards from every collection at once. (The omni leader itself has
      // collection "all-access", so it appears here as a pickable leader.)
    } else if (!state.activeCollection
        || (card.collection || COLLECTION_DEFAULT) !== state.activeCollection) {
      // Collections gate everything else: the grid only ever shows the collection
      // the user opened from the picker. With no collection chosen nothing shows
      // (the picker screen is displayed in its place). The omni leader never
      // appears inside a normal collection.
      return false;
    }

    // Leader-first browsing: with no leader picked the grid shows ONLY leaders,
    // so you choose who to build around first; once a leader is chosen it drops
    // out and the grid shows just that leader's colours. Skipped for collections
    // that have no leaders (otherwise they'd look empty), and skipped entirely
    // when "View all" is on.
    if (!category && collectionHasLeader && !state.viewAll) {
      if (!leader) {
        if (card.category !== "leader") return false;
      } else if (card.category === "leader") {
        // Keep leaders visible in Dual Leader mode until the SECOND one is picked.
        if (leadersReady) return false;
      }
    }

    return (!query || evaluateSearchQuery(query, card, state.searchMode))
      && (!category || card.category === category)
      && (!colors.length || colors.some(pick => card.colors.includes(pick)))
      && (!el.costFilter.value || String(displayCost(card)) === el.costFilter.value)
      && (!el.powerFilter.value || String(card.power) === el.powerFilter.value)
      && (!el.counterFilter.value || String(card.counter) === el.counterFilter.value)
      && (!el.rarityFilter.value || card.rarity === el.rarityFilter.value)
      && (!el.blockFilter.value || card.block === el.blockFilter.value)
      && (!state.rotationOnly || !/^test/i.test(card.cardNumber))
      // Once a leader is picked the grid is restricted to its colours, so what
      // you see is what you can actually play. Leaders and tokens are exempt,
      // "View all" lifts the restriction entirely, and the all-access omni leader
      // (every colour) can play anything.
      && (state.viewAll
        || colorsUnrestricted()
        || !leader
        || card.category === "leader"
        || card.category === "token"
        || card.colors.some(cardColor => leaderColors.has(cardColor)));
  }).sort(compareCards);
}

// Standard OPTCG colour order. Anything unrecognised (or colourless) sorts last.
const COLOR_SORT_ORDER = ["red", "green", "blue", "purple", "black", "yellow"];

// A card's colours as sorted rank numbers, so mono-colour cards group ahead of
// the dual-colour cards that share their first colour (Red, then Red/Green…).
function colorRanks(card) {
  const colors = Array.isArray(card?.colors) ? card.colors : [];
  const ranks = colors
    .map(color => {
      const index = COLOR_SORT_ORDER.indexOf(String(color).trim().toLowerCase());
      return index === -1 ? COLOR_SORT_ORDER.length : index;
    })
    .sort((x, y) => x - y);

  return ranks.length ? ranks : [COLOR_SORT_ORDER.length];
}

function compareByColor(a, b) {
  const left = colorRanks(a);
  const right = colorRanks(b);

  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    // A missing entry means fewer colours, which sorts first.
    const x = i < left.length ? left[i] : -1;
    const y = i < right.length ? right[i] : -1;
    if (x !== y) return x - y;
  }
  return 0;
}

// Colour is ALWAYS the primary grouping; the chosen sort field orders cards
// within each colour.
function compareCards(a, b) {
  const byColor = compareByColor(a, b);
  if (byColor !== 0) return byColor;

  if (state.sortField === "cost") return displayCost(a) - displayCost(b) || a.cardNumber.localeCompare(b.cardNumber);
  if (state.sortField === "name") return a.name.localeCompare(b.name) || a.cardNumber.localeCompare(b.cardNumber);
  if (state.sortField === "power") return Number(a.power || 0) - Number(b.power || 0) || a.cardNumber.localeCompare(b.cardNumber);
  return a.cardNumber.localeCompare(b.cardNumber);
}

function displayCost(card) {
  return Number(card.category === "leader" ? card.life || 0 : card.cost || 0);
}

function searchableText(card) {
  return [
    card.name,
    card.id,
    card.cardNumber,
    card.setCode,
    card.block,
    card.category,
    card.type,
    card.typeGuess,
    card.attribute,
    card.colors.join(" "),
    card.rarity,
    card.effects,
    card.keywords.join(" ")
  ].join(" ").toLowerCase();
}

// Put " && " or " || " into the search box at the cursor (or in place of the
// selected text), with one space either side, and leave the cursor after it.
// Settings → Screen → Page size. "auto" (the default) lets index.html shrink
// the page on smaller screens; a number fixes it. Kept on this device only.
function setupPageSizeSetting() {
  const select = document.getElementById("setPageSize");
  if (!select) return;
  let mode = "auto";
  try { mode = localStorage.getItem("cc_page_zoom") || "auto"; } catch (_) {}
  if (![...select.options].some(option => option.value === mode)) mode = "auto";
  select.value = mode;
  const note = document.getElementById("pageSizeNow");
  const showNow = () => { if (note) note.textContent = `Now: ${Math.round(pageZoom() * 100)}%`; };
  showNow();
  select.addEventListener("change", () => {
    try {
      if (select.value === "auto") localStorage.removeItem("cc_page_zoom");
      else localStorage.setItem("cc_page_zoom", select.value);
    } catch (_) {}
    if (typeof window.ccApplyPageZoom === "function") window.ccApplyPageZoom();
    showNow();
    queueDeckTableResize();
  });
  window.addEventListener("resize", showNow);
}

function insertSearchOperator(op) {
  const input = el.searchInput;
  if (!input || (op !== "&&" && op !== "||")) return;
  const value = input.value;
  const focused = document.activeElement === input;
  const start = focused && input.selectionStart != null ? input.selectionStart : value.length;
  const end = focused && input.selectionEnd != null ? input.selectionEnd : value.length;
  const before = value.slice(0, start).replace(/\s+$/, "");
  const after = value.slice(end).replace(/^\s+/, "");
  const head = (before ? before + " " : "") + op + " ";
  input.value = head + after;
  input.focus();
  try { input.setSelectionRange(head.length, head.length); } catch (_) { /* type=search may refuse */ }
}

// whenEmpty: the answer when there are no words to look for (blank, or only
// operators).
function evaluateSearchQuery(query, card, mode = "AND", whenEmpty = true) {
  const tokens = tokenizeSearch(query);
  let index = 0;

  // A missing word ("luffy ||", "()") is undefined and leaves the other side as it is.
  const both = (a, b) => a === undefined ? b : b === undefined ? a : a && b;
  const either = (a, b) => a === undefined ? b : b === undefined ? a : a || b;

  function parseExpression() {
    let value = parseTerm();
    while (tokens[index] === "||") {
      index += 1;
      // Parse before combining, so the index always moves past this side. Skipping
      // it once the left side matched made "(luffy || zoro) && red" miss Luffy.
      const next = parseTerm();
      value = either(value, next);
    }
    return value;
  }

  function parseTerm() {
    let value = parseFactor();
    while (index < tokens.length && tokens[index] !== ")" && tokens[index] !== "||") {
      if (tokens[index] === "&&") index += 1;
      else if (mode === "OR") {
        const rest = parseTerm();
        return either(value, rest);
      }
      // Evaluate the factor FIRST so the token index always advances. Writing
      // `value = value && parseFactor()` short-circuits once value is false -
      // parseFactor() never runs, index never moves, and the loop spins forever.
      // That was the "a space in the search freezes the page" crash (any query
      // whose first word doesn't match, e.g. "straw hat").
      const next = parseFactor();
      value = both(value, next);
    }
    return value;
  }

  function parseFactor() {
    const token = tokens[index];
    // No word here: past the end, or an operator the callers deal with.
    if (token === undefined || token === ")" || token === "||") return undefined;
    index += 1;
    if (token === "&&") return undefined;
    if (token === "(") {
      const value = parseExpression();
      if (tokens[index] === ")") index += 1;
      return value;
    }
    return matchSearchToken(card, token);
  }

  const result = parseExpression();
  return result === undefined ? whenEmpty : result;
}

function tokenizeSearch(query) {
  const tokens = [];
  const pattern = /\[[^\]]+\]|\(|\)|&&|\|\||[^\s()]+/g;
  let match;
  while ((match = pattern.exec(query)) !== null) tokens.push(match[0]);
  return tokens;
}

function matchSearchToken(card, token) {
  const text = searchableText(card);
  const exact = token.match(/^\[(.+)\]$/);
  if (exact) return text.includes(exact[1].toLowerCase());

  const range = token.match(/^(\d+)\.\.(\d+)$/);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return [displayCost(card), Number(card.power || 0), Number(card.counter || 0), Number(card.life || 0)]
      .some(value => value >= min && value <= max);
  }

  return text.includes(token.toLowerCase());
}

function populateFilterOptions() {
  setSelectOptions(el.costFilter, "Cost", uniqueValues(card => String(displayCost(card))).sort((a, b) => Number(a) - Number(b)));
  setSelectOptions(el.powerFilter, "Power", uniqueValues(card => String(card.power)).sort((a, b) => Number(a) - Number(b)));
  setSelectOptions(el.counterFilter, "Counter", uniqueValues(card => String(card.counter)).sort((a, b) => Number(a) - Number(b)));
  setSelectOptions(el.rarityFilter, "Rarity", uniqueValues(card => card.rarity));
  setSelectOptions(el.blockFilter, "Block", uniqueValues(card => card.block));
}

function uniqueValues(reader) {
  return [...new Set(state.cards.map(reader).filter(value => value !== "" && value !== "undefined"))];
}

function setSelectOptions(select, label, values) {
  select.innerHTML = `<option value="">${label}</option>` + values
    .map(value => `<option value="${escapeAttr(value)}">${escapeHtml(value)}</option>`)
    .join("");
}

function setToggle(onButton, offButton, isOn) {
  onButton.classList.toggle("active", isOn);
  offButton.classList.toggle("active", !isOn);
}

function renderAll() {
  // Adding/removing a card re-renders the builder, which would reset the card
  // library + deck list scroll back to the top ("scrolls up on every click").
  // Capture the real scroll containers' offsets and restore them afterwards.
  // (#cardGrid scrolls the library; .deck-board-scroll wraps the deck list.)
  const keepScroll = [el.cardGrid, document.querySelector(".deck-board-scroll")]
    .filter(Boolean)
    .map(node => [node, node.scrollTop]);

  showView(state.activeView);
  renderHome();
  renderBuilder();
  renderGame();

  keepScroll.forEach(([node, top]) => { if (top) node.scrollTop = top; });
}

function renderHome() {
  const leader = getCard(state.leaderId);
  const counts = {
    leader: cardsByCategory("leader").length,
    character: cardsByCategory("character").length,
    event: cardsByCategory("event").length,
    stage: cardsByCategory("stage").length
  };

  el.homeLeader.textContent = leader ? leader.name : "None";
  el.homeDeckCount.textContent = String(deckMainCount());
  el.homePoolCount.textContent = String(state.cards.length || 0);
  el.leaderTotal.textContent = String(counts.leader);
  el.characterTotal.textContent = String(counts.character);
  el.eventTotal.textContent = String(counts.event);
  el.stageTotal.textContent = String(counts.stage);

  // The visible "library at a glance" numbers on the home page. Collections counts
  // the real sets (the catch-all "Everything else" bucket isn't one).
  const setStat = (id, value) => {
    const node = document.getElementById(id);
    if (node) node.textContent = Number(value).toLocaleString();
  };
  setStat("homeStatCards", state.cards.length || 0);
  setStat("homeStatLeaders", counts.leader);
  setStat("homeStatCollections", CARD_COLLECTIONS.filter(entry => entry.slug !== "everything-else").length);
}

function renderBuilder() {
  const leader = getCard(state.leaderId);
  const mainCount = deckMainCount();
  const warnings = [];

  el.deckTitle.textContent = state.deckName || el.deckName.value.trim() || "Untitled Deck";
  el.deckCount.textContent = String(mainCount);
  const anySize = allowAnyDeckSize();
  if (el.deckCountCap) el.deckCountCap.textContent = anySize ? " cards" : "/50";
  if (el.allowAnyDeckSize) el.allowAnyDeckSize.checked = anySize;

  if (!leader) warnings.push(state.dualLeader ? "Choose 2 leaders." : "Choose exactly 1 leader.");
  else if (state.dualLeader && !getCard(state.leaderId2)) warnings.push("Dual Leader: choose a second leader.");
  // No "Main deck has N cards" line: it pushed the whole deck down a row, and the
  // N/50 counter beside the deck name already shows it (user's call, v296).

  el.deckWarnings.innerHTML = warnings.map(text => `<div class="warning">${escapeHtml(text)}</div>`).join("");
  el.leaderSlot.innerHTML = leader ? renderDeckRow(leader, 1, true) : `<div class="empty">Leader slot</div>`;

  // Dual Leader: keep the toggle in sync and render the second leader slot.
  if (el.dualLeaderToggle) el.dualLeaderToggle.checked = state.dualLeader;
  if (el.unrestrictedToggle) el.unrestrictedToggle.checked = Boolean(state.unrestricted);
  if (el.leaderSlot2) {
    el.leaderSlot2.hidden = !state.dualLeader;
    if (state.dualLeader) {
      const leader2 = getCard(state.leaderId2);
      el.leaderSlot2.innerHTML = leader2 ? renderDeckRow(leader2, 1, true) : `<div class="empty">Leader 2 slot</div>`;
      observeLazyImages(el.leaderSlot2);
    }
  }

  // Tokens render in the SAME grid as the deck cards. They used to sit in a
  // separate panel below, which fell outside the fixed-height scroll area and
  // so was effectively invisible. They carry a TOKEN badge instead of a copy
  // count and are never part of deckMainCount(), so the 50/50 total is unaffected.
  const entries = deckEntries();
  // Tokens come last, also cheapest-first.
  const tokenCards = state.tokens
    .map(id => getCard(id))
    .filter(Boolean)
    .sort(deckSortComparator);

  const deckMarkup = entries.map(entry => renderDeckRow(entry.card, entry.qty)).join("");
  const tokenMarkup = tokenCards.map(card => renderTokenRow(card)).join("");

  // Tokens render inline in the deck grid above (badged TOKEN); there is no
  // separate token section.
  el.deckList.innerHTML = (deckMarkup + tokenMarkup) ||
    `<div class="empty">Add up to 50 non-leader cards.</div>`;

  // Lazy-load art for the leader slot + deck-list cards (they hold no base64).
  observeLazyImages(el.leaderSlot);
  observeLazyImages(el.deckList);

  renderCardGrid();
  renderSavedDecks();
  queueDeckTableResize();
}

// A token type in the deck grid: same card visual, but badged TOKEN rather than
// carrying a copy count, since a type is simply available or not.
function renderTokenRow(card) {
  return `
    <div class="deck-row token-row" data-card-id="${escapeAttr(card.id)}" title="Token - does not count toward the 50">
      <div class="mini-card-art">${cardVisual(card)}</div>
      <span class="qty token-qty">TOKEN</span>
      <div class="deck-row-actions">
        <button class="deck-icon-btn remove-card-btn" type="button" data-remove="${escapeAttr(card.id)}" aria-label="Remove token ${escapeAttr(card.name)}" title="Remove token"><span aria-hidden="true">-</span></button>
      </div>
    </div>
  `;
}

function renderDeckRow(card, qty, isLeader = false) {
  // The leader has no quantity, so it only gets a remove button. Everything else
  // gets +/- so copies can be adjusted without hunting for the card in the
  // library again.
  const controls = isLeader
    ? `<button class="deck-icon-btn remove-card-btn" type="button" data-clear-leader aria-label="Remove leader" title="Remove"><span aria-hidden="true">-</span></button>`
    : `<button class="deck-icon-btn add-card-btn" type="button" data-add="${escapeAttr(card.id)}" aria-label="Add one ${escapeAttr(card.name)}" title="Add one"><span aria-hidden="true">+</span></button>
       <button class="deck-icon-btn remove-card-btn" type="button" data-remove="${escapeAttr(card.id)}" aria-label="Remove one ${escapeAttr(card.name)}" title="Remove one"><span aria-hidden="true">-</span></button>`;

  // Non-leader cards get a "start in play" (⚡) button + a badge when copies are
  // set to start on the board / in a pile instead of the deck.
  const startCount = isLeader ? 0 : startingCountFor(card.id);
  const startBadge = startCount
    ? `<span class="start-badge" title="${escapeAttr(startingSummaryFor(card.id))}">⚡${startCount}</span>`
    : "";
  const startBtn = isLeader
    ? ""
    : `<button class="deck-icon-btn start-zone-btn${startCount ? " has-start" : ""}" type="button" data-start="${escapeAttr(card.id)}" aria-label="Set starting zone for ${escapeAttr(card.name)}" title="Start in play"><span aria-hidden="true">⚡</span></button>`;

  return `
    <div class="deck-row" data-card-id="${escapeAttr(card.id)}">
      <div class="mini-card-art">${cardVisual(card)}${startBadge}</div>
      <span class="qty">${qty}</span>
      <div class="deck-row-actions">
        ${controls}
        ${startBtn}
      </div>
    </div>
  `;
}

// The little popover for choosing which zone a card's copies start in.
let startMenuEl = null;
function closeStartMenu() {
  if (startMenuEl) { startMenuEl.remove(); startMenuEl = null; }
  document.removeEventListener("click", onStartMenuOutside, true);
  document.removeEventListener("keydown", onStartMenuKey, true);
}
function onStartMenuOutside(event) {
  if (startMenuEl && !startMenuEl.contains(event.target)) closeStartMenu();
}
function onStartMenuKey(event) { if (event.key === "Escape") closeStartMenu(); }

function openStartMenu(cardId, anchorEl) {
  const card = getCard(cardId);
  if (!card) return;
  closeStartMenu();

  const menu = document.createElement("div");
  menu.className = "start-menu";
  startMenuEl = menu;

  const render = () => {
    const total = state.deck[cardId] || 0;
    const placed = startingCountFor(cardId);
    const zoneButtons = START_ZONES.map(zone => {
      const disabled = placed >= total || startingZoneUsed(zone.key) >= zone.cap;
      return `<button type="button" class="start-zone-add" data-add-zone="${zone.key}"${disabled ? " disabled" : ""}>+ ${escapeHtml(zone.label)}</button>`;
    }).join("");
    const current = placed
      ? `<div class="start-menu-current">${
          startingEntriesFor(cardId).map(entry =>
            `<span class="start-chip">${escapeHtml(START_ZONE_LABEL[entry.zone] || entry.zone)}<button type="button" data-remove-zone="${escapeAttr(entry.zone)}" aria-label="Remove">✕</button></span>`
          ).join("")
        }<button type="button" class="start-clear" data-clear-start>Reset to deck</button></div>`
      : `<div class="start-menu-hint">Choose a zone to start a copy there instead of shuffling it into your deck.</div>`;

    menu.innerHTML = `
      <div class="start-menu-head">
        <strong>${escapeHtml(card.name)}</strong>
        <span>${placed} of ${total} start in play</span>
      </div>
      <div class="start-menu-zones">${zoneButtons}</div>
      ${current}
    `;
  };
  render();

  menu.addEventListener("click", event => {
    event.stopPropagation();
    const addZone = event.target.closest("[data-add-zone]")?.dataset.addZone;
    if (addZone) { addStartingCard(cardId, addZone); render(); return; }
    const removeZone = event.target.closest("[data-remove-zone]")?.dataset.removeZone;
    if (removeZone) { removeStartingCard(cardId, removeZone); render(); return; }
    if (event.target.closest("[data-clear-start]")) { clearStartingFor(cardId); render(); }
  });

  document.body.appendChild(menu);

  // Anchor it under the ⚡ button, flipping up / clamping in if it would spill.
  const z = pageZoom();
  const screenRect = anchorEl.getBoundingClientRect();
  const rect = { left: screenRect.left / z, top: screenRect.top / z, bottom: screenRect.bottom / z };
  const viewW = window.innerWidth / z, viewH = window.innerHeight / z;
  menu.style.position = "fixed";
  menu.style.zIndex = "10001";
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = Math.min(rect.left, viewW - mw - 8);
  let top = rect.bottom + 6;
  if (top + mh > viewH - 8) top = Math.max(8, rect.top - mh - 6);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${top}px`;

  setTimeout(() => {
    document.addEventListener("click", onStartMenuOutside, true);
    document.addEventListener("keydown", onStartMenuKey, true);
  }, 0);
}

function renderSavedDecks() {
  const groups = savedDeckGroups({ keepEmpty: true });
  const { folders, assign } = deckFolderData();
  const folderList = [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  if (el.savedDecksSort && window.getDeckSortMode) el.savedDecksSort.value = window.getDeckSortMode();

  const folderSelect = (deck, index) => `
          <label class="saved-deck-folder">Folder
            <select data-deck-folder="${index}" autocomplete="off">
              <option value="">No folder</option>
              ${folderList.map(folder => `<option value="${escapeAttr(folder.id)}"${assign[deck.name] === folder.id ? " selected" : ""}>${escapeHtml(folder.name)}</option>`).join("")}
              <option value="__new">+ New folder…</option>
            </select>
          </label>`;
  // Folded folders (v301). Same list the Multiplayer deck picker's Hide/Show
  // uses ("none" = the decks in no folder), so it's remembered and synced.
  const folded = new Set(deckFolderData().hidden || []);
  const groupId = group => (group.folder ? group.folder.id : "none");
  const foldButton = (group, label) => {
    const open = !folded.has(groupId(group));
    return `<button type="button" class="saved-folder-toggle" data-folder-fold="${escapeAttr(groupId(group))}" aria-expanded="${open}" title="${open ? "Fold this folder up" : "Open this folder"}"><span class="saved-folder-caret" aria-hidden="true">${open ? "▾" : "▸"}</span>${label}</button>`;
  };
  const folderHead = group => group.folder
    ? `<div class="saved-folder-head${folded.has(groupId(group)) ? " folded" : ""}">
        ${foldButton(group, `<strong>📁 ${escapeHtml(group.folder.name)}</strong>`)}
        <span>${group.items.length} deck${group.items.length === 1 ? "" : "s"}</span>
        <button type="button" class="ghost" data-folder-rename="${escapeAttr(group.folder.id)}">Rename</button>
        <button type="button" class="ghost danger" data-folder-delete="${escapeAttr(group.folder.id)}">Delete folder</button>
      </div>${group.items.length || folded.has(groupId(group)) ? "" : `<div class="saved-folder-empty">No decks here yet - pick this folder from a deck's Folder menu.</div>`}`
    : (folderList.length ? `<div class="saved-folder-head${folded.has("none") ? " folded" : ""}">${foldButton(group, "<strong>No folder</strong>")}<span>${group.items.length} deck${group.items.length === 1 ? "" : "s"}</span></div>` : "");
  const decks = groups.flatMap(group => group.items);
  el.savedDeckList.innerHTML = (total || folderList.length)
    ? groups.map(group => folderHead(group) + (folderList.length && folded.has(groupId(group)) ? [] : group.items).map(({ deck, index }) => {
      const leader = getCard(deck.leaderId);
      const count = deckSnapshotCount(deck.deck);

      return `
      <article class="saved-deck-row">
        <div class="saved-deck-leader-art">
          ${leader ? cardVisual(leader) : `<div class="proxy-card">No Leader</div>`}
        </div>
        <div class="saved-deck-info">
          <strong>${escapeHtml(deck.name)}</strong>
          <span>${leader ? escapeHtml(leader.name) : "No leader"} · ${count}/50 main deck</span>
          <small>${escapeHtml(deck.savedAt ? new Date(deck.savedAt).toLocaleString() : "No save date")}</small>
        </div>
        <div class="saved-deck-actions">
          <button type="button" data-load-deck="${index}">Load</button>
          <button class="ghost danger" type="button" data-delete-deck="${index}">Delete</button>
          ${folderSelect(deck, index)}
        </div>
      </article>
    `;
    }).join("")).join("")
    : `<div class="empty">No saved decks yet. Name a deck and hit Save.</div>`;
  void decks;
  // The leader thumbnails are light-pool cards whose art lives in the cache, so
  // kick off their lazy load — without this the thumbnails stayed black.
  observeLazyImages(el.savedDeckList);
}

function queueDeckTableResize() {
  requestAnimationFrame(updateDeckTableHeight);
}

function updateDeckTableHeight() {
  const builderMain = document.querySelector(".builder-main");
  const deckTable = document.querySelector(".deck-table");
  const deckList = document.querySelector(".deck-list");
  const leaderSlot = document.querySelector(".leader-slot");
  const board = document.querySelector(".deck-board-scroll");
  if (!builderMain || !deckTable || !deckList || !board) return;

  const entries = deckEntries().length;
  const deckListWidth = Math.max(1, deckList.getBoundingClientRect().width / pageZoom());
  // "Bigger cards" (classic layout): wider columns, taller rows.
  const bigCards = !document.documentElement.classList.contains("deck-v2")
    && !!document.querySelector(".builder-window.cards-big");
  // Classic layout: fixed card-wide columns 6px apart (v300).
  const classicLayout = !document.documentElement.classList.contains("deck-v2");
  const minColumnWidth = bigCards ? 134 : classicLayout ? 100 : 98;
  const columnGap = classicLayout ? 6 : 28;
  const columns = Math.max(1, Math.floor((deckListWidth + columnGap) / (minColumnWidth + columnGap)));
  const mainRows = entries ? Math.ceil(entries / columns) : 1;
  // Open a bit taller than a single cramped row - enough to show one full row
  // plus a peek of the next (so it reads as scrollable) - without reserving two
  // whole rows, which felt too big. Real multi-row decks still grow past this,
  // and the `max` cap below keeps it on screen.
  const MIN_VISIBLE_ROWS = 1.5;
  const visualRows = Math.max(mainRows, MIN_VISIBLE_ROWS);

  const cardRowHeight = bigCards ? 162 : 148;
  const rowGap = 12;
  const boardPadding = 28;
  const deckChrome = 88;
  const warningHeight = el.deckWarnings.children.length ? 38 : 0;
  const boardHeight = boardPadding + Math.max(148, visualRows * cardRowHeight + Math.max(0, visualRows - 1) * rowGap);
  const desired = Math.ceil(deckChrome + warningHeight + boardHeight);
  const max = Math.floor(builderMain.getBoundingClientRect().height / pageZoom() * 0.72);
  const min = state.leaderId || entries ? 230 : 170;
  const height = Math.max(min, Math.min(desired, max));

  builderMain.style.setProperty("--deck-table-height", `${height}px`);
}

// The site-wide page zoom (index.html shrinks the page on smaller screens, v304).
// Screen positions (getBoundingClientRect, mouse clientX/Y, innerWidth) are in
// screen pixels; styles and layout sizes are in page pixels = screen / zoom.
function pageZoom() {
  const z = Number(window.ccPageZoom);
  return z > 0 && z <= 4 ? z : 1;
}

// Card count per collection, so the picker tiles show how much is in each.
function collectionCounts() {
  const counts = {};
  CARD_COLLECTIONS.forEach(entry => { counts[entry.slug] = 0; });
  state.cards.forEach(card => {
    const slug = normalizeCollectionSlug(card.collection);
    counts[slug] = (counts[slug] || 0) + 1;
  });
  return counts;
}

// The collection picker: one tile per group. Shown until a collection is opened.
// Collections the user has hidden (tucked into the "Hidden" strip, out of the
// main grid). Per-device.
const HIDDEN_COLLECTIONS_KEY = "cc_hidden_collections";
function getHiddenCollectionSlugs() {
  try {
    const a = JSON.parse(localStorage.getItem(HIDDEN_COLLECTIONS_KEY) || "[]");
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}
function setCollectionHidden(slug, hidden) {
  const set = new Set(getHiddenCollectionSlugs());
  if (hidden) set.add(slug); else set.delete(slug);
  try { localStorage.setItem(HIDDEN_COLLECTIONS_KEY, JSON.stringify([...set])); } catch {}
}

// Favourite collections: starred ones are listed first. Follows the account to
// other devices (userDataSync.js).
const FAVORITE_COLLECTIONS_KEY = "cc_favorite_collections";
function getFavoriteCollectionSlugs() {
  try {
    const a = JSON.parse(localStorage.getItem(FAVORITE_COLLECTIONS_KEY) || "[]");
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}
function setCollectionFavorite(slug, favorite) {
  const list = getFavoriteCollectionSlugs().filter(s => s !== slug);
  if (favorite) list.push(slug);
  try { localStorage.setItem(FAVORITE_COLLECTIONS_KEY, JSON.stringify(list)); } catch {}
  syncPush(FAVORITE_COLLECTIONS_KEY);
}

function renderCollectionPicker() {
  if (!el.collectionPicker) return;
  const counts = collectionCounts();
  const hiddenSet = new Set(getHiddenCollectionSlugs());
  const favoriteSet = new Set(getFavoriteCollectionSlugs());
  el.collectionPicker.innerHTML = "";

  // While the shared library is still downloading in the background, uploaded
  // collections may show a low/zero count for a moment. Say so, so it doesn't
  // read as "my cards are gone".
  if (state.sharedSyncing) {
    const note = document.createElement("div");
    note.className = "collection-sync-note";
    note.innerHTML = `<span class="collection-loading-spinner"></span>Syncing uploaded cards…`;
    el.collectionPicker.appendChild(note);
  }

  // Special all-access leader tile: opens EVERY collection at once (the omni
  // leader plays any card, any colour). Placed first so it stands out.
  const omniTile = document.createElement("button");
  omniTile.type = "button";
  omniTile.className = "collection-tile collection-tile-omni has-art";
  omniTile.dataset.collection = ALL_ACCESS_COLLECTION;
  omniTile.style.backgroundImage =
    `linear-gradient(180deg, rgba(0,0,0,.1), rgba(0,0,0,.72)), url("${escapeAttr(OMNI_LEADER_IMAGE)}")`;
  omniTile.innerHTML = `
    <span class="collection-tile-name">Ichigo &amp; Luffy &amp; Naruto</span>
    <span class="collection-tile-count">All collections</span>
  `;
  omniTile.addEventListener("click", () => openCollection(ALL_ACCESS_COLLECTION));
  el.collectionPicker.appendChild(omniTile);

  const hidden = [];
  // Favourites first; otherwise the usual order (sort is stable).
  const ordered = [...CARD_COLLECTIONS].sort((a, b) =>
    (favoriteSet.has(b.slug) ? 1 : 0) - (favoriteSet.has(a.slug) ? 1 : 0));
  ordered.forEach(entry => {
    if (hiddenSet.has(entry.slug)) { hidden.push(entry); return; } // tucked away below

    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "collection-tile" + (entry.image ? " has-art" : "");
    tile.dataset.collection = entry.slug;
    // Optional cover art per collection - set `image` on the CARD_COLLECTIONS
    // entry (a path under images/). Rendered behind a dark scrim so the name and
    // count stay readable.
    if (entry.image) {
      tile.style.backgroundImage =
        `linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.75)), url("${escapeAttr(entry.image)}")`;
    }
    tile.innerHTML = `
      <span class="collection-tile-name">${escapeHtml(entry.name)}</span>
      <span class="collection-tile-count">${counts[entry.slug] || 0} cards</span>
    `;
    tile.addEventListener("click", () => openCollection(entry.slug));

    // Star in the other corner: favourite collections are listed first.
    const favorite = favoriteSet.has(entry.slug);
    if (favorite) tile.classList.add("is-favorite");
    const favBtn = document.createElement("span");
    favBtn.className = "collection-fav-btn";
    favBtn.setAttribute("role", "button");
    favBtn.setAttribute("aria-pressed", favorite ? "true" : "false");
    favBtn.title = favorite ? "Remove from favourites" : "Add to favourites (listed first)";
    favBtn.setAttribute("aria-label", favBtn.title);
    favBtn.textContent = favorite ? "★" : "☆";
    favBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      setCollectionFavorite(entry.slug, !favorite);
      renderCollectionPicker();
    });
    tile.appendChild(favBtn);

    // Small "hide" control in the corner — tucks this collection into the Hidden
    // strip. It's a span (not a nested button) so it's valid inside the tile
    // button; stopPropagation keeps the tile from opening when you hide it.
    const hideBtn = document.createElement("span");
    hideBtn.className = "collection-hide-btn";
    hideBtn.title = "Hide this collection";
    hideBtn.setAttribute("role", "button");
    hideBtn.setAttribute("aria-label", "Hide collection");
    hideBtn.textContent = "🙈";
    hideBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      setCollectionHidden(entry.slug, true);
      renderCollectionPicker();
    });
    tile.appendChild(hideBtn);

    el.collectionPicker.appendChild(tile);
  });

  // "New collection" tile - anyone can add their own set.
  const addTile = document.createElement("button");
  addTile.type = "button";
  addTile.className = "collection-tile collection-tile-add";
  addTile.innerHTML = `<span class="collection-add-plus">+</span><span class="collection-tile-name">New collection</span>`;
  addTile.addEventListener("click", () => openCollectionEditor(null));
  el.collectionPicker.appendChild(addTile);

  // Hidden collections, tucked into a compact strip out of the way. Each shows a
  // chip you can still open, plus a button to bring it back to the grid.
  if (hidden.length) {
    const strip = document.createElement("div");
    strip.className = "hidden-collections";
    const title = document.createElement("div");
    title.className = "hidden-collections-title";
    title.textContent = `Hidden (${hidden.length})`;
    strip.appendChild(title);
    const list = document.createElement("div");
    list.className = "hidden-collections-list";
    hidden.forEach(entry => {
      const chip = document.createElement("div");
      chip.className = "hidden-collection-chip";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "hc-open";
      open.textContent = `${entry.name} (${counts[entry.slug] || 0})`;
      open.title = "Open this collection";
      open.addEventListener("click", () => openCollection(entry.slug));
      const show = document.createElement("button");
      show.type = "button";
      show.className = "hc-show";
      show.title = "Unhide — put back in the grid";
      show.setAttribute("aria-label", "Unhide collection");
      show.textContent = "↩";
      show.addEventListener("click", () => {
        setCollectionHidden(entry.slug, false);
        renderCollectionPicker();
      });
      chip.appendChild(open);
      chip.appendChild(show);
      list.appendChild(chip);
    });
    strip.appendChild(list);
    el.collectionPicker.appendChild(strip);
  }
}

function openCollection(slug) {
  state.activeCollection = normalizeCollectionSlug(slug);
  renderCardGrid();
  // The official list is big, so it's only fetched the first time you open it.
  if (state.activeCollection === OFFICIAL_COLLECTION) ensureOfficialCardsLoaded();
}

function closeCollection() {
  state.activeCollection = null;
  renderCardGrid();
}

function renderCardGrid() {
  clearTimeout(state.searchRenderTimer);

  // Still fetching the shared library: show a friendly loading state instead of
  // an empty grid and "0 cards".
  if (state.cardsLoading) {
    if (el.collectionBack) el.collectionBack.hidden = true;
    if (el.collectionEdit) el.collectionEdit.hidden = true;
    if (el.collectionGuessTypes) el.collectionGuessTypes.hidden = true;
    if (el.collectionCountPill) el.collectionCountPill.hidden = true;
    if (el.collectionHeading) el.collectionHeading.textContent = "Collections";
    if (el.cardGrid) el.cardGrid.style.display = "none";
    if (el.collectionPicker) {
      el.collectionPicker.style.display = "grid";
      el.collectionPicker.innerHTML = `<div class="collection-loading"><span class="collection-loading-spinner"></span>Loading cards…</div>`;
    }
    return;
  }

  // No collection open: show the picker in place of the card grid. Toggle with
  // inline display (not the [hidden] attribute) - the .collection-picker /
  // .card-grid CSS sets `display`, which overrides [hidden], so relying on the
  // attribute left both panels stuck until a full page reload.
  const browsing = Boolean(state.activeCollection);
  if (el.collectionPicker) el.collectionPicker.style.display = browsing ? "none" : "grid";
  if (el.cardGrid) el.cardGrid.style.display = browsing ? "" : "none";
  if (el.collectionBack) el.collectionBack.hidden = !browsing;
  // The Edit-collection button only shows to the collection's owner and the
  // admin (me). Legacy collections with no owner show it to the admin only.
  if (el.collectionEdit) {
    el.collectionEdit.hidden = !browsing
      || !(isAdminAccount() || isCollectionOwner(state.activeCollection));
  }
  // "Guess types": the admin and the collection's owner/editors can have the
  // types line read off the pictures of cards that have none (search only).
  if (el.collectionGuessTypes) {
    const slug = state.activeCollection;
    el.collectionGuessTypes.hidden = !browsing
      || !(isAdminAccount() || isCollectionEditor(slug))
      || !state.cards.some(card => card.collection === slug && !card.type && card.__storageKey);
  }
  if (el.viewAllToggle) {
    el.viewAllToggle.hidden = !browsing;
    el.viewAllToggle.classList.toggle("active", Boolean(state.viewAll));
    el.viewAllToggle.setAttribute("aria-pressed", state.viewAll ? "true" : "false");
    el.viewAllToggle.textContent = state.viewAll ? "Leader-First" : "View All";
  }
  if (el.collectionCountPill) el.collectionCountPill.hidden = !browsing;
  if (el.collectionHeading) {
    el.collectionHeading.textContent = browsing
      ? collectionName(state.activeCollection)
      : "Collections";
  }

  if (!browsing) {
    renderCollectionPicker();
    if (el.collectionHint) el.collectionHint.textContent = "";
    return;
  }

  // The official collection fetches its ~2500 cards the first time it's opened.
  if (state.officialLoading && state.activeCollection === OFFICIAL_COLLECTION) {
    el.filteredCount.textContent = "…";
    if (el.collectionHint) el.collectionHint.textContent = "";
    el.cardGrid.innerHTML = `<div class="collection-loading"><span class="collection-loading-spinner"></span>Loading the official card list…</div>`;
    return;
  }

  const cards = filteredCards();
  el.filteredCount.textContent = String(cards.length);
  el.cardGrid.innerHTML = "";

  // Explain the leader-first filter, so a small count reads as "filtered"
  // rather than "my cards are missing".
  if (el.collectionHint) {
    const leader = getCard(state.leaderId);
    const total = state.cards.length;
    el.collectionHint.textContent = (el.categoryFilter.value || state.viewAll)
      ? ""
      : !leader
        ? `Pick a leader to start — showing leaders only (${total} cards in all)`
        : state.unrestricted
          ? `Unrestricted — every colour can go in this deck (${total} cards in all)`
          : `${leader.name}'s colours only — clear the leader to switch (${total} cards in all)`;
  }

  if (!cards.length) {
    el.cardGrid.innerHTML = `<div class="empty">No custom cards match those filters.</div>`;
    return;
  }

  const template = document.querySelector("#cardTemplate");
  cards.forEach(card => {
    const node = template.content.cloneNode(true);
    const article = node.querySelector(".card-tile");
    const image = node.querySelector(".card-image");
    const name = node.querySelector(".card-body strong");
    const meta = node.querySelector(".card-body span");
    const deleteButton = node.querySelector('[data-action="delete"]');
    const editButton = node.querySelector('[data-action="edit"]');

    article.dataset.id = card.id;
    // Unique key (number + collection) so hover/preview/edit resolve to THIS
    // exact card, not another collection's card that shares the number.
    article.dataset.cardKey = projectCardKey(card);
    image.innerHTML = cardVisual(card);
    // How many are in the deck already (badge in the corner, v301).
    image.dataset.qty = String((state.deck && state.deck[card.id]) || 0);
    name.textContent = card.name;
    meta.textContent = cardMeta(card);

    if (card.category === "leader") {
      article.querySelector('[data-action="add"]').textContent = "Leader";
    }

    if (card.imported && deleteButton) {
      deleteButton.hidden = false;
    }

    if (card.imported && editButton) {
      editButton.hidden = false;
    }

    // Alt-art cycle - only shown for cards that actually have extra art.
    // Cycles which art THIS player sees/plays with (stored per device).
    const artCount = cardArtCount(card);
    if (artCount > 1) {
      const idx = altArtIndexFor(card);
      const altBtn = document.createElement("button");
      altBtn.type = "button";
      altBtn.className = "card-alt-btn" + (idx > 0 ? " active" : "");
      altBtn.textContent = `${idx > 0 ? "★" : "☆"} Art ${idx + 1}/${artCount}`;
      altBtn.title = "Cycle this card's artwork (default + alt arts)";
      altBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        cycleAltArtPref(card);
        renderCardGrid();
      });
      (image || article).appendChild(altBtn);
    }

    el.cardGrid.appendChild(node);
  });

  // Start lazy-loading art for the tiles now in the grid (only those near the
  // viewport actually fetch their image).
  observeLazyImages(el.cardGrid);
}

function scheduleCardGridRender() {
  clearTimeout(state.searchRenderTimer);
  state.searchRenderTimer = setTimeout(renderCardGrid, 160);
}

// Small bounded LRU of already-resolved card art (URL or dataURL), keyed by
// storageKey#artIndex. Re-rendering a grid / deck list / saved-decks list rebuilds
// its innerHTML, which recreates every lazy <img> blank and re-fetches it from
// IndexedDB - the async gap is the "cards flash black when I type / add a card"
// flicker. Serving a src straight from this cache paints instantly with no flash.
// Capped so base64 art can't re-accumulate into the mobile-OOM territory the
// light pool was built to avoid (~400 * ~90KB ≈ 35MB worst case).
const ART_MEM_CACHE = new Map();
const ART_MEM_CACHE_MAX = 400;
function artMemGet(key) {
  if (!key || !ART_MEM_CACHE.has(key)) return undefined;
  const url = ART_MEM_CACHE.get(key);
  ART_MEM_CACHE.delete(key); ART_MEM_CACHE.set(key, url);   // bump as most-recent
  return url;
}
function artMemSet(key, url) {
  if (!key || !url) return;
  if (ART_MEM_CACHE.has(key)) ART_MEM_CACHE.delete(key);
  ART_MEM_CACHE.set(key, url);
  while (ART_MEM_CACHE.size > ART_MEM_CACHE_MAX) {
    ART_MEM_CACHE.delete(ART_MEM_CACHE.keys().next().value);  // evict oldest
  }
}

function cardVisual(card) {
  // Only use a direct src if the SELECTED art is actually in memory. For a light
  // pool card the main image may be a plain URL (kept in memory) while its ALTS
  // live only in the cache - so when an alt is selected there's no direct src and
  // we must lazy-load that specific art index. (Falling back to the main URL here
  // was why "only some alts came back" for URL-image cards.)
  const idx = altArtIndexFor(card);
  const list = cardArtList(card);
  const direct = list[idx] || (idx === 0 ? (card && card.imageUrl) || "" : "");
  if (direct) {
    // Linked pictures (most cards now) only load when the tile is near the screen.
    return `
      <img
        alt="${escapeAttr(card.name)}"
        src="${escapeAttr(direct)}"
        loading="lazy"
        decoding="async"
        data-fallback-name="${escapeAttr(card.name)}"
        data-fallback-number="${escapeAttr(card.cardNumber)}"
        data-fallback-color="${escapeAttr(colorValue(card))}"
      >
    `;
  }

  // The selected art (main or an alt) lives in the cache, not in memory.
  if (card && card.__storageKey && (card.__cachedImg || card.__altCount)) {
    // Already resolved once this session? Paint it straight from memory so a
    // re-render (typing, adding a card) doesn't flash black while IndexedDB reads.
    const memHit = artMemGet(`${card.__storageKey}#${idx}`);
    if (memHit) {
      return `
      <img
        alt="${escapeAttr(card.name)}"
        src="${escapeAttr(memHit)}"
        data-fallback-name="${escapeAttr(card.name)}"
        data-fallback-number="${escapeAttr(card.cardNumber)}"
        data-fallback-color="${escapeAttr(colorValue(card))}"
      >
    `;
    }
    // First time: a placeholder <img> tagged with its cache key + art index;
    // observeLazyImages() fills it in from IndexedDB when the tile nears the
    // viewport, so a huge library never loads all its images at once.
    return `
      <img
        class="lazy-card-img"
        alt="${escapeAttr(card.name)}"
        data-lazy-key="${escapeAttr(card.__storageKey)}"
        data-lazy-index="${idx}"
        data-fallback-name="${escapeAttr(card.name)}"
        data-fallback-number="${escapeAttr(card.cardNumber)}"
        data-fallback-color="${escapeAttr(colorValue(card))}"
      >
    `;
  }

  return proxyCardMarkup(card?.name || "Empty", card?.cardNumber || "", colorValue(card));
}

// Lazy-load the base64 artwork for on-screen card tiles only. Card images total
// hundreds of MB across the library, so the pool keeps just metadata; each tile's
// art is fetched from the IndexedDB cache when it nears the viewport. This is what
// keeps memory bounded (and stopped phones crashing on load).
let __lazyImgObserver = null;
function ensureLazyImgObserver() {
  if (__lazyImgObserver || typeof IntersectionObserver === "undefined") return __lazyImgObserver;
  __lazyImgObserver = new IntersectionObserver((entries, obs) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const img = entry.target;
      obs.unobserve(img);
      loadLazyCardImage(img);
    });
  }, { rootMargin: "300px" });
  return __lazyImgObserver;
}

// Resolve a card's display image URL, fetching from the cache when the light
// pool holds no in-memory art. Used by hover-zoom and the Inspect dialog.
async function resolveCardImageUrl(card) {
  if (!card) return "";
  const idx = altArtIndexFor(card);
  const list = cardArtList(card);
  const direct = list[idx] || (idx === 0 ? card.imageUrl || "" : "");
  if (direct) return direct;
  if (card.__storageKey) {
    try {
      const library = await getCardLibrary();
      if (library && library.getCachedArt) {
        const url = await library.getCachedArt(card.__storageKey, idx);
        if (url) artMemSet(`${card.__storageKey}#${idx}`, url);
        return url;
      }
    } catch (_) {}
  }
  return "";
}

// A CORS-clean picture of a card's MAIN art, for reading text off it (the types
// scanner draws it on a canvas). Hosts that send no CORS headers go through the
// image proxy.
async function cardScanImage(card) {
  let url = cardArtList(card)[0] || "";
  if (!url && card.__storageKey) {
    try {
      const library = await getCardLibrary();
      url = (library && library.getCachedArt ? await library.getCachedArt(card.__storageKey, 0) : "") || "";
    } catch (_) {}
  }
  if (!url) return null;
  const load = (src) => new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  return (await load(url))
    || (/^https?:/i.test(url) ? await load(`${IMAGE_PROXY}?url=${encodeURIComponent(url)}&w=760&output=jpg`) : null);
}

// "Guess types" tool (js/typeGuessTool.js): reads the types line off the cards in
// a collection that have none and saves it as a search-only guess.
async function openTypeGuesser(slug) {
  if (!slug) return;
  let tool, library;
  try {
    [tool, library] = await Promise.all([import("./js/typeGuessTool.js?v=3"), getCardLibrary()]);
  } catch (error) {
    toast("The types scanner couldn't load. Check your connection and try again.");
    return;
  }
  if (!library || !library.saveTypeGuesses) { toast("The shared card library isn't available right now."); return; }
  tool.openTypeGuessTool({
    title: collectionName(slug),
    cards: state.cards.filter(card => card.collection === slug),
    vocabCards: (collection) => state.cards.filter(card => card.collection === collection),
    getImage: cardScanImage,
    save: (guesses) => library.saveTypeGuesses(guesses),
    // Guesses become the cards' real types (they then show on the card and work
    // in the type filters, not just in search).
    accept: async (types) => {
      const result = await library.acceptTypeGuesses(types);
      populateFilterOptions();
      return result;
    },
    onChange: () => renderCardGrid()
  });
}

// Cards that just arrived without types: read the types line off their pictures in
// the background and keep it as a search-only guess, so nobody has to remember to
// press "Guess types". Quiet unless it found something.
async function autoGuessTypesFor(storageKeys) {
  try {
    const wanted = new Set((storageKeys || []).filter(Boolean));
    const cards = state.cards.filter(card => wanted.has(card.__storageKey) && !card.type && !card.typeGuess && !card.donCard);
    if (!cards.length) return;
    const [tool, library] = await Promise.all([import("./js/typeGuessTool.js?v=3"), getCardLibrary()]);
    if (!library || !library.saveTypeGuesses) return;
    const results = await tool.scanCards({
      cards,
      vocabCards: (collection) => state.cards.filter(card => card.collection === collection),
      getImage: cardScanImage
    });
    const guesses = {};
    results.forEach((result, card) => {
      if (result.found && result.confidence >= tool.CONFIDENT) guesses[card.__storageKey] = result.types;
    });
    const count = Object.keys(guesses).length;
    if (!count) return;
    await library.saveTypeGuesses(guesses);
    state.cards.forEach(card => { if (guesses[card.__storageKey]) card.typeGuess = guesses[card.__storageKey]; });
    toast(`Read the types of ${count} new card${count === 1 ? "" : "s"} from ${count === 1 ? "its picture" : "their pictures"} (used for search)`);
  } catch (error) {
    console.warn("Could not guess types for the new cards:", error);
  }
}

async function loadLazyCardImage(img) {
  const key = img.getAttribute("data-lazy-key");
  if (!key || img.dataset.lazyLoaded) return;
  img.dataset.lazyLoaded = "1";
  const index = Number(img.getAttribute("data-lazy-index")) || 0;
  try {
    const library = await getCardLibrary();
    const url = library && library.getCachedArt ? await library.getCachedArt(key, index) : "";
    if (url) { img.src = url; artMemSet(`${key}#${index}`, url); }
    else img.classList.add("lazy-card-img-empty");
  } catch (_) {
    img.classList.add("lazy-card-img-empty");
  }
}

function observeLazyImages(root) {
  const scope = root || document;
  const imgs = scope.querySelectorAll("img.lazy-card-img[data-lazy-key]:not([data-lazy-seen])");
  const obs = ensureLazyImgObserver();
  imgs.forEach(img => {
    img.setAttribute("data-lazy-seen", "1");
    if (obs) obs.observe(img);
    else loadLazyCardImage(img);   // no IntersectionObserver support: just load it
  });
}

// ── Pack opener ─────────────────────────────────────────────────────────────
// A first "open a booster" feature: 12 random cards from your pool, revealed with
// a tap-to-open animation. Original code (not copied from any other site) so it
// uses the sim's real cards + the lazy-image cache. A seed for the future draft
// mode. Built entirely in JS so index.html only needs the button.
const PACK_SIZE = 12;

// Rough rarity tier from a card's rarity text, for the reveal glow.
function packRarityClass(card) {
  const r = String(card && card.rarity || "").toLowerCase();
  if (/sec|secret/.test(r)) return "pack-rarity-sec";
  if (/sr|super|special|leader/.test(r)) return "pack-rarity-sr";
  if (/\brare\b|(^|[^a-z])r([^a-z]|$)/.test(r)) return "pack-rarity-r";
  return "";
}

// A card that shouldn't appear in a pack: DON!! cards and LEADERS (you get a set
// leader in draft, and leaders aren't pack pulls).
function isDraftBanned(c) {
  if (!draftBannedNumbers.size || !c) return false;
  return draftBannedNumbers.has(String(c.cardNumber || "").toLowerCase()) || draftBannedNumbers.has(String(c.id || "").toLowerCase());
}

function isPackableCard(c) {
  return c && !c.donCard && !c.omniLeader && String(c.category || c.cardType).toLowerCase() !== "leader" && !isDraftBanned(c);
}

// Which collection packs draw from ("" = all collections). Set for draft; the
// plain "Open a Pack" always uses all.
let packCollectionFilter = "";

// Pick N cards from the pool. Draws without repeats when the pool is big enough,
// skips DON!! cards + leaders, and honors the chosen collection.
function pickPackCards(n) {
  let pool = (state.cards || []).filter(isPackableCard);
  if (packCollectionFilter) {
    // One collection, or several joined by commas (a draft tournament can draft
    // from more than one).
    const allowed = new Set(String(packCollectionFilter).split(",").map(s => s.trim()).filter(Boolean));
    pool = pool.filter(c => allowed.has(c.collection || COLLECTION_DEFAULT));
  }
  if (!pool.length) return [];
  const picks = [];
  const used = new Set();
  let guard = 0;
  while (picks.length < n && guard++ < n * 50) {
    const c = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length >= n && used.has(c.id)) continue;
    used.add(c.id);
    picks.push(c);
  }
  return picks;
}

let packOverlayEl = null;
function ensurePackOverlay() {
  if (packOverlayEl) return packOverlayEl;
  const overlay = document.createElement("div");
  overlay.className = "pack-overlay";
  overlay.id = "packOverlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="pack-stage">
      <button type="button" class="pack-booster" id="packBooster" aria-label="Open the pack">
        <span class="pack-booster-foil"></span>
        <span class="pack-booster-logo">GOLDS<br>CUSTOMS</span>
        <span class="pack-booster-hint">Tap to open</span>
      </button>
      <div class="pack-reveal" hidden>
        <div class="pack-cards" id="packCards"></div>
        <div class="pack-actions">
          <button type="button" class="red-button" id="packAgain">Open another</button>
          <button type="button" class="ghost" id="packClose">Close</button>
        </div>
      </div>
      <!-- Draft only: a secondary shortcut to skip the tap-through and open every
           remaining pack at once. Individual opening (tap the pack / "Open next
           pack") always stays available alongside it. -->
      <button type="button" class="ghost pack-skip-all" id="packSkipAll" hidden>⏩ Open all packs</button>
      <img class="pack-zoom" id="packZoom" alt="" hidden>
    </div>`;
  document.body.appendChild(overlay);
  packOverlayEl = overlay;

  // The overlay closes ONLY via its own Close / Cancel button — clicking the
  // backdrop or pressing Esc no longer closes it, so you can't lose an opened
  // pack (or, in a multiplayer draft, abandon your opponent) by a stray click.
  overlay.querySelector("#packClose").addEventListener("click", closePack);
  // #packAgain uses .onclick (set by restoreNormalPackButtons / onDraftPackRevealed)
  // so its action can switch between "open another" and the draft steps.
  overlay.querySelector("#packAgain").onclick = () => startPackOpen();
  overlay.querySelector("#packSkipAll").addEventListener("click", openAllDraftPacks);
  overlay.querySelector("#packBooster").addEventListener("click", revealPack);

  // Hover a revealed card to zoom it big (like the deck builder). Resolves the
  // art from the cache the same way, and a token guards fast hovering.
  const zoom = overlay.querySelector("#packZoom");
  const cardsWrap = overlay.querySelector("#packCards");
  let zoomToken = 0;
  cardsWrap.addEventListener("mouseover", (e) => {
    const tile = e.target.closest && e.target.closest(".pack-card");
    if (!tile) return;
    const card = currentPack[Number(tile.dataset.packIdx)];
    if (!card) return;
    const token = ++zoomToken;
    resolveCardImageUrl(card).then(url => {
      if (token !== zoomToken) return;
      if (url) { zoom.src = url; zoom.hidden = false; }
    });
  });
  cardsWrap.addEventListener("mouseout", (e) => {
    const to = e.relatedTarget;
    if (!to || !cardsWrap.contains(to)) { zoomToken++; zoom.hidden = true; }
  });
  return overlay;
}

function closePack() {
  if (packOverlayEl) packOverlayEl.hidden = true;
  packDraftMode = false;
  restoreNormalPackButtons();
}

// Put the pack overlay's buttons back to the plain "Open another / Close" mode
// after a draft used them for "Open next pack / Cancel draft".
function restoreNormalPackButtons() {
  if (!packOverlayEl) return;
  const again = packOverlayEl.querySelector("#packAgain");
  const close = packOverlayEl.querySelector("#packClose");
  const skip = packOverlayEl.querySelector("#packSkipAll");
  if (again) { again.hidden = false; again.textContent = "Open another"; again.onclick = () => startPackOpen(); }
  if (close) { close.hidden = false; close.textContent = "Close"; close.onclick = null; }
  if (skip) skip.hidden = true;   // "Open all" is a draft-only shortcut
}

let currentPack = [];

// Reset to the unopened-booster state and draw a new pack.
function startPackOpen() {
  const overlay = ensurePackOverlay();
  currentPack = pickPackCards(PACK_SIZE);
  const booster = overlay.querySelector("#packBooster");
  const reveal = overlay.querySelector(".pack-reveal");
  const cards = overlay.querySelector("#packCards");
  cards.innerHTML = "";
  reveal.hidden = true;
  booster.hidden = false;
  booster.classList.remove("pack-booster-opening");
}

// Rip the booster open and flip the cards up, staggered.
function revealPack() {
  const overlay = ensurePackOverlay();
  const booster = overlay.querySelector("#packBooster");
  const reveal = overlay.querySelector(".pack-reveal");
  const cards = overlay.querySelector("#packCards");
  if (booster.classList.contains("pack-booster-opening")) return;
  booster.classList.add("pack-booster-opening");

  cards.innerHTML = currentPack.map((card, i) => `
    <div class="pack-card ${packRarityClass(card)}" style="--pack-i:${i}" data-pack-idx="${i}" title="${escapeAttr(card.name)}">
      <div class="pack-card-inner">
        <div class="pack-card-face pack-card-back"></div>
        <div class="pack-card-face pack-card-front">${cardVisual(card)}</div>
      </div>
    </div>`).join("");

  // After the tear, show the cards and flip them in one by one.
  setTimeout(() => {
    booster.hidden = true;
    reveal.hidden = false;
    observeLazyImages(cards);   // load the revealed art from the cache
    const tiles = [...cards.querySelectorAll(".pack-card")];
    tiles.forEach((tile, i) => setTimeout(() => tile.classList.add("revealed"), 90 * i));
    if (packDraftMode) onDraftPackRevealed();
  }, 520);
}

// ── Draft (multiplayer only) ────────────────────────────────────────────────
// Open 10 packs, keep everything you pull, then build a deck from ONLY those
// cards on a 15-minute timer. Draft is multiplayer-only now: the standalone Solo
// Draft and plain "Open a Pack" entries were removed from the home page, and the
// pack opener / builder below are driven by the multiplayer draft (see
// beginMultiplayerDraft). Their solo-only branches are left in place, unreachable.
// These are the defaults. A tournament's organiser can change all three for its draft
// matches; the settings are read from the room in maybeStartMultiplayerDraft().
let DRAFT_PACKS = 10;
let DRAFT_MINUTES = 15;
let DRAFT_DECK_SIZE = 40;   // draft decks are 40 cards (smaller than a normal 50)
// Card numbers (lowercase) a tournament has banned: never put in packs or offered as leaders.
let draftBannedNumbers = new Set();
const OMNI_LEADER_ID = "OMNI-999";
let packDraftMode = false;
let draftPool = [];          // every card pulled across the 10 packs (with dupes)
let draftPacksOpened = 0;
let draftDeck = {};          // { cardId: qty } chosen for the deck
let draftTimer = null;
let draftAutoOpening = false; // "Open all packs" is auto-playing the reveals
let draftPacksDone = false;   // packs finished → in (or entering) the builder

// Called after each draft pack is revealed: bank the pulls and set up the next
// step ("Open next pack" until 10, then "Build your deck").
function onDraftPackRevealed() {
  // Ignore a stray late reveal that lands after we've already left pack-opening
  // (e.g. an in-flight animation finishing right after "Skip to builder").
  if (draftPacksDone || draftPacksOpened >= DRAFT_PACKS) return;
  const overlay = ensurePackOverlay();
  draftPool.push(...currentPack);
  draftPacksOpened += 1;
  const again = overlay.querySelector("#packAgain");
  // During "Open all packs" auto-play the buttons are driven by the loop, not the
  // user — leave them as the loop set them.
  if (draftAutoOpening) return;
  again.hidden = false;
  if (draftPacksOpened >= DRAFT_PACKS) {
    again.textContent = `Build your deck → (${draftPool.length} cards)`;
    again.onclick = finishDraftPacks;
  } else {
    again.textContent = `Open next pack (${draftPacksOpened}/${DRAFT_PACKS})`;
    again.onclick = draftOpenNextPack;
  }
}

// One click = one full pack: reveal the booster on screen, or draw + reveal the
// next one. Kept as an explicit button (alongside "Open all packs") plus the pool
// tap. After the last pack it routes to the deck builder.
function draftOpenNextPack() {
  if (draftAutoOpening || draftPacksDone) return;
  if (draftPacksOpened >= DRAFT_PACKS) { finishDraftPacks(); return; }
  const booster = packOverlayEl && packOverlayEl.querySelector("#packBooster");
  const showing = booster && !booster.hidden && !booster.classList.contains("pack-booster-opening");
  if (showing) {
    revealPack();               // reveal the pack currently on the table
  } else {
    startPackOpen();            // draw a fresh booster…
    setTimeout(revealPack, 160); // …and tear it open
  }
}

// Finish the pack-opening phase and go to the deck builder (solo or multiplayer).
function finishDraftPacks() {
  draftAutoOpening = false;
  draftPacksDone = true;
  if (mpDraft) openMultiplayerDraftBuilder();
  else openDraftBuilder();
}

// "Open all packs": play through every remaining pack's reveal animation in
// sequence, showing all 120 cards, with the button turning into "Skip to builder"
// so you can jump straight in at any point. Works for solo + multiplayer draft.
async function autoPlayAllPacks() {
  if (draftAutoOpening || draftPacksDone) return;
  draftAutoOpening = true;
  const overlay = ensurePackOverlay();
  const again = overlay.querySelector("#packAgain");
  const skip = overlay.querySelector("#packSkipAll");
  if (again) again.hidden = true;                 // loop drives the flow now
  if (skip) { skip.textContent = "⏭ Skip to builder"; skip.onclick = skipDraftToBuilder; }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const boosterEl = () => overlay.querySelector("#packBooster");

  while (draftPacksOpened < DRAFT_PACKS && draftAutoOpening) {
    const showing = boosterEl() && !boosterEl().hidden;
    if (!showing) { startPackOpen(); await sleep(160); }
    const before = draftPacksOpened;
    revealPack();                                   // banks via onDraftPackRevealed (~520ms)
    // Wait until this pack is banked (or the user skips).
    for (let i = 0; i < 40 && draftPacksOpened === before && draftAutoOpening; i++) await sleep(60);
    if (!draftAutoOpening) return;                  // skip pressed → skipDraftToBuilder handles the rest
    await sleep(650);                               // let the revealed cards be seen
  }
  if (draftAutoOpening && draftPacksOpened >= DRAFT_PACKS) finishDraftPacks();
}

function skipDraftToBuilder() {
  draftAutoOpening = false;
  draftPacksDone = true;                            // block any in-flight late reveal
  while (draftPacksOpened < DRAFT_PACKS) {
    draftPool.push(...pickPackCards(PACK_SIZE));
    draftPacksOpened += 1;
  }
  if (mpDraft) openMultiplayerDraftBuilder();
  else openDraftBuilder();
}

// "Open all packs": kicks off the animated auto-play (see autoPlayAllPacks).
function openAllDraftPacks() {
  if (!packDraftMode) return;
  autoPlayAllPacks();
}

// Aggregate the pool into { cardId: {card, count} } so the builder can cap copies
// at how many you actually pulled.
function draftPoolCounts() {
  const map = new Map();
  draftPool.forEach(card => {
    const entry = map.get(card.id);
    if (entry) entry.count += 1;
    else map.set(card.id, { card, count: 1 });
  });
  return [...map.values()];
}

let draftBuilderEl = null;
function ensureDraftBuilder() {
  if (draftBuilderEl) return draftBuilderEl;
  const el2 = document.createElement("div");
  el2.className = "draft-builder";
  el2.id = "draftBuilder";
  el2.hidden = true;
  el2.innerHTML = `
    <div class="draft-top">
      <div class="draft-leader" id="draftLeader"></div>
      <div class="draft-info">
        <strong>Draft — build your deck</strong>
        <span id="draftCount">0 cards</span>
      </div>
      <div class="draft-timer" id="draftTimer">15:00</div>
      <button type="button" class="red-button" id="draftReady">Ready</button>
    </div>
    <div class="draft-main">
      <div class="draft-pool" id="draftPoolGrid"></div>
      <div class="draft-decklist" id="draftDeckList"></div>
    </div>`;
  document.body.appendChild(el2);
  draftBuilderEl = el2;
  el2.querySelector("#draftReady").addEventListener("click", finishDraft);
  // Hover-zoom in the draft builder, reusing the pack zoom preview.
  const zoom = document.createElement("img");
  zoom.className = "pack-zoom"; zoom.hidden = true; el2.appendChild(zoom);
  let zt = 0;
  el2.addEventListener("mouseover", (e) => {
    const t = e.target.closest && e.target.closest("[data-draft-card]");
    if (!t) return;
    const card = getCard(t.getAttribute("data-draft-card"));
    if (!card) return;
    const token = ++zt;
    resolveCardImageUrl(card).then(url => { if (token === zt && url) { zoom.src = url; zoom.hidden = false; } });
  });
  el2.addEventListener("mouseout", (e) => {
    const to = e.relatedTarget;
    if (!to || !el2.contains(to)) { zt++; zoom.hidden = true; }
  });
  return el2;
}

function openDraftBuilder() {
  closePack();
  packDraftMode = false;
  const el2 = ensureDraftBuilder();
  const leader = getCard(OMNI_LEADER_ID);
  el2.querySelector("#draftLeader").innerHTML =
    `<div class="draft-leader-art">${leader ? cardVisual(leader) : ""}</div><span>Leader: ${leader ? escapeHtml(leader.name) : "Rainbow Leader"}</span>`;
  observeLazyImages(el2.querySelector("#draftLeader"));
  el2.hidden = false;
  renderDraftBuilder();
  // 15-minute countdown; auto-finish at 0.
  const end = Date.now() + DRAFT_MINUTES * 60 * 1000;
  clearInterval(draftTimer);
  draftTimer = setInterval(() => {
    const left = Math.max(0, end - Date.now());
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    const t = el2.querySelector("#draftTimer");
    if (t) t.textContent = `${m}:${String(s).padStart(2, "0")}`;
    if (left <= 0) { clearInterval(draftTimer); finishDraft(); }
  }, 500);
}

function renderDraftBuilder() {
  const el2 = ensureDraftBuilder();
  const counts = draftPoolCounts();
  const total = Object.values(draftDeck).reduce((a, b) => a + b, 0);
  el2.querySelector("#draftCount").textContent = `${total}/${DRAFT_DECK_SIZE} cards`;

  // Pool: each pulled card, with how many you've added / how many you pulled.
  el2.querySelector("#draftPoolGrid").innerHTML = counts.map(({ card, count }) => {
    const used = draftDeck[card.id] || 0;
    return `<div class="draft-cell${used ? " in-deck" : ""}" data-draft-card="${escapeAttr(card.id)}" data-draft-add>
      <div class="draft-cell-art">${cardVisual(card)}</div>
      <span class="draft-cell-count">${used}/${count}</span>
    </div>`;
  }).join("") || `<div class="empty">No cards drafted.</div>`;

  // Deck list: cards you've added, click to remove one.
  const deckEntries = counts.filter(({ card }) => draftDeck[card.id]);
  el2.querySelector("#draftDeckList").innerHTML =
    `<div class="draft-decklist-head">Your deck (${total})</div>` +
    (deckEntries.map(({ card }) => `
      <div class="draft-deck-row" data-draft-card="${escapeAttr(card.id)}" data-draft-remove>
        <div class="draft-deck-art">${cardVisual(card)}</div>
        <span class="draft-deck-qty">x${draftDeck[card.id]}</span>
        <span class="draft-deck-name">${escapeHtml(card.name)}</span>
      </div>`).join("") || `<div class="empty">Click cards on the left to add them.</div>`);

  observeLazyImages(el2);
}

// Update just the clicked pool cell's badge/highlight (not the whole grid, which
// would re-fetch every image and flicker), plus the small deck list + count.
function refreshDraftCell(id) {
  if (!draftBuilderEl) return;
  const cell = [...draftBuilderEl.querySelectorAll(".draft-cell")]
    .find(c => c.getAttribute("data-draft-card") === id);
  if (!cell) return;
  const pulled = draftPool.filter(c => c.id === id).length;
  const used = draftDeck[id] || 0;
  cell.classList.toggle("in-deck", used > 0);
  const badge = cell.querySelector(".draft-cell-count");
  if (badge) badge.textContent = `${used}/${pulled}`;
}
function renderDraftDeckAndCount() {
  if (!draftBuilderEl) return;
  const total = Object.values(draftDeck).reduce((a, b) => a + b, 0);
  draftBuilderEl.querySelector("#draftCount").textContent = `${total}/${DRAFT_DECK_SIZE} cards`;
  const deckEntries = draftPoolCounts().filter(({ card }) => draftDeck[card.id]);
  draftBuilderEl.querySelector("#draftDeckList").innerHTML =
    `<div class="draft-decklist-head">Your deck (${total})</div>` +
    (deckEntries.map(({ card }) => `
      <div class="draft-deck-row" data-draft-card="${escapeAttr(card.id)}" data-draft-remove>
        <div class="draft-deck-art">${cardVisual(card)}</div>
        <span class="draft-deck-qty">x${draftDeck[card.id]}</span>
        <span class="draft-deck-name">${escapeHtml(card.name)}</span>
      </div>`).join("") || `<div class="empty">Click cards on the left to add them.</div>`);
  observeLazyImages(draftBuilderEl.querySelector("#draftDeckList"));
}

// Delegated add/remove on the draft builder.
document.addEventListener("click", (e) => {
  if (!draftBuilderEl || draftBuilderEl.hidden) return;
  // In a multiplayer draft, a locked deck can't be edited until you unlock.
  if (mpDraft && mpDraft.locked) return;
  const add = e.target.closest && e.target.closest("[data-draft-add]");
  const remove = e.target.closest && e.target.closest("[data-draft-remove]");
  if (add) {
    const id = add.getAttribute("data-draft-card");
    const pulled = draftPool.filter(c => c.id === id).length;
    const total = Object.values(draftDeck).reduce((a, b) => a + b, 0);
    if (total >= DRAFT_DECK_SIZE) { toast(`Deck is full (${DRAFT_DECK_SIZE} cards).`); return; }
    if ((draftDeck[id] || 0) < pulled) {
      draftDeck[id] = (draftDeck[id] || 0) + 1;
      refreshDraftCell(id);
      renderDraftDeckAndCount();
    }
    return;
  }
  if (remove) {
    const id = remove.getAttribute("data-draft-card");
    if (draftDeck[id]) {
      draftDeck[id] -= 1;
      if (!draftDeck[id]) delete draftDeck[id];
      refreshDraftCell(id);
      renderDraftDeckAndCount();
    }
  }
});

// Right-click a pool card to add the MAX copies you pulled of it at once (capped
// at the 50-card deck size). A quick way to fill out playsets while drafting.
document.addEventListener("contextmenu", (e) => {
  if (!draftBuilderEl || draftBuilderEl.hidden) return;
  const add = e.target.closest && e.target.closest("[data-draft-add]");
  if (!add) return;
  e.preventDefault();                        // no browser menu on a pool card
  if (mpDraft && mpDraft.locked) return;     // locked deck can't be edited
  const id = add.getAttribute("data-draft-card");
  const pulled = draftPool.filter(c => c.id === id).length;
  let total = Object.values(draftDeck).reduce((a, b) => a + b, 0);
  let changed = false;
  while ((draftDeck[id] || 0) < pulled && total < DRAFT_DECK_SIZE) {
    draftDeck[id] = (draftDeck[id] || 0) + 1;
    total++;
    changed = true;
  }
  if (changed) { refreshDraftCell(id); renderDraftDeckAndCount(); }
  else if (total >= DRAFT_DECK_SIZE) toast(`Deck is full (${DRAFT_DECK_SIZE} cards).`);
});

// A random deck map { cardId: qty } of `size` cards, max 4 of each. Draws from the
// SAME pool the draft used (respects the chosen collection), skipping leaders/DON!!.
function randomDeckMap(size) {
  let pool = (state.cards || []).filter(isPackableCard);
  if (packCollectionFilter) pool = pool.filter(c => (c.collection || COLLECTION_DEFAULT) === packCollectionFilter);
  if (!pool.length) pool = (state.cards || []).filter(isPackableCard);
  const map = {};
  let total = 0, guard = 0;
  while (total < size && guard++ < size * 80 && pool.length) {
    const c = pool[Math.floor(Math.random() * pool.length)];
    if ((map[c.id] || 0) >= 4) continue;
    map[c.id] = (map[c.id] || 0) + 1;
    total++;
  }
  return map;
}

// Lock in the drafted deck and drop into a practice game. Solo: the opponent you
// also control uses the SAME leader as you (the rainbow leader) with a RANDOM
// 50-card deck, so you don't have to build two decks.
function finishDraft() {
  // In a multiplayer draft the Ready button locks/submits through the network
  // flow instead of dropping straight into a solo practice game.
  if (mpDraft) { mpToggleLock(); return; }
  clearInterval(draftTimer);
  const total = Object.values(draftDeck).reduce((a, b) => a + b, 0);
  if (total !== DRAFT_DECK_SIZE) {
    toast(`Your deck must be exactly ${DRAFT_DECK_SIZE} cards (currently ${total}).`);
    return;
  }
  const yourDeck = {
    leaderId: OMNI_LEADER_ID,
    name: "Draft Deck",
    deck: { ...draftDeck },
    tokens: [],
    startingCards: []
  };
  const opponentDeck = {
    leaderId: OMNI_LEADER_ID,
    name: "Random Opponent",
    deck: randomDeckMap(DRAFT_DECK_SIZE),
    tokens: [],
    startingCards: []
  };
  try {
    sessionStorage.setItem("custom-cards-sim-practice-decks", JSON.stringify({
      player: yourDeck,
      opponent: opponentDeck,
      donDecks: { player: "", opponent: "" }
    }));
  } catch (e) {}
  if (draftBuilderEl) draftBuilderEl.hidden = true;
  window.location.href = "html/self.html";
}

// ── Multiplayer Draft ───────────────────────────────────────────────────────
// A real two-player draft. Entered from the multiplayer lobby, which sends both
// players here with ?draft=1&room=CODE&player=pN&pool=<collection>. Both open 10
// packs from the shared pool, then build a 50-card deck on a SHARED 15-minute
// clock (anchored server-side the moment both are in the builder) with chat and a
// ready/lock button. When the clock runs out any missing cards are auto-filled
// from that player's own pulls; when both players have locked (or time out) the
// drafted decks are submitted and the normal match-start flow deals the game.
// Runs here (not on multiplayer.html) so it reuses the working pack opener +
// deck-builder rendering (state.cards, cardVisual, the lazy-image cache) instead
// of re-porting all of it. See [[pack-opener-and-draft]].
let mpDraft = null;          // { room, slot, pool, svc, user, nick, ... } while drafting
const MP_DRAFT_WARN_MS = [10, 5, 3, 1].map(m => m * 60 * 1000);

// Draft rules chosen by a tournament's organiser (packs, build time, deck size, bans).
function applyTournamentDraftSettings(meta) {
  const d = (meta && meta.draft) || {};
  const pick = (value, min, max, fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  DRAFT_PACKS = pick(d.packs, 1, 30, DRAFT_PACKS);
  DRAFT_MINUTES = pick(d.minutes, 3, 180, DRAFT_MINUTES);
  DRAFT_DECK_SIZE = pick(d.deckSize, 20, 60, DRAFT_DECK_SIZE);
  draftBannedNumbers = new Set(Object.values((meta && meta.banned) || {}).map(n => String(n).trim().toLowerCase()).filter(Boolean));
}

function getMpDraftParams() {
  const p = new URLSearchParams(location.search);
  if (p.get("draft") !== "1") return null;
  const room = String(p.get("room") || "").trim().toUpperCase();
  const slot = p.get("player");
  if (!room || (slot !== "p1" && slot !== "p2")) return null;
  return { room, slot, pool: p.get("pool") || "" };
}

// Full-screen "setting up…" cover shown while the card pool finishes loading, so
// the home page isn't visible behind the draft during startup.
function showMpDraftCover(text) {
  let cover = document.getElementById("mpDraftCover");
  if (!cover) {
    cover = document.createElement("div");
    cover.id = "mpDraftCover";
    cover.className = "mp-draft-cover";
    document.body.appendChild(cover);
  }
  cover.innerHTML = `<div class="mp-draft-cover-box"><div class="mp-draft-spinner"></div><p>${escapeHtml(text || "Setting up your draft…")}</p></div>`;
  cover.hidden = false;
  return cover;
}
function hideMpDraftCover() {
  const cover = document.getElementById("mpDraftCover");
  if (cover) cover.hidden = true;
}

async function whenCardsReady(timeoutMs = 40000) {
  const start = Date.now();
  // Wait for the FULL pool, not just the first streamed batch. loadCardPool sets
  // state.cards to the bundled cards immediately (state.sharedSyncing = true),
  // then streams in the whole shared library and only flips sharedSyncing → false
  // once the complete pool is assembled. Opening packs on the early partial pool
  // is what made the draft feel non-random — it was drawing from ~24 bundled
  // cards instead of the 2000+ card library.
  while (Date.now() - start < timeoutMs) {
    const haveCards = state.cards && state.cards.length;
    const fullyLoaded = state.sharedSyncing === false;   // set only when done
    if (haveCards && fullyLoaded) return true;
    await new Promise(r => setTimeout(r, 150));
  }
  return Boolean(state.cards && state.cards.length);   // timed out — use what we have
}

// Entry point, called during boot. Returns true if we took over the page for a
// multiplayer draft (so normal home init can be skipped where it matters).
async function maybeStartMultiplayerDraft() {
  const params = getMpDraftParams();
  if (!params) return false;

  document.documentElement.classList.add("mp-draft-mode");
  showMpDraftCover("Connecting to your draft room…");

  let svc, firebaseApp;
  try {
    [firebaseApp, svc] = await Promise.all([
      import("./js/firebase/firebaseApp.js"),
      import("./js/firebase/multiplayerService.js?v=quick-5")
    ]);
    await firebaseApp.signInGuest();
  } catch (e) {
    showMpDraftCover("Couldn't connect to the draft room. Return to the lobby and try again.");
    return true;
  }

  let user = null;
  try { user = await firebaseApp.waitForUser(); } catch (e) {}
  if (!user) {
    showMpDraftCover("Couldn't sign in for multiplayer. Return to the lobby and try again.");
    return true;
  }

  mpDraft = {
    ...params,
    svc,
    user,
    nick: (window.ccAccount && window.ccAccount.user && window.ccAccount.user.displayName) || "Player",
    // Each player drafts under a rainbow leader; the omni leader is the default
    // until they pick a different one from the leader panel in the builder.
    leaderId: OMNI_LEADER_ID,
    startedAt: null,
    warned: new Set(),
    locked: false,
    submitted: false,
    launching: false,
    unsubDraft: null,
    unsubMatch: null,
    unsubChat: null,
    timer: null
  };

  // A tournament match carries its own draft settings and ban list on the room.
  try {
    const room = await svc.getMatch(params.room);
    if (room && room.tournament) applyTournamentDraftSettings(room.tournament);
  } catch (e) { /* default settings are fine */ }

  showMpDraftCover("Loading the card pool…");
  const ready = await whenCardsReady();
  if (!ready) { showMpDraftCover("Cards took too long to load. Refresh to retry."); return true; }

  hideMpDraftCover();
  beginMultiplayerDraft();
  return true;
}

// Open the 10 packs from the chosen pool (reuses the solo pack-open machinery,
// but the "Build your deck" button routes to the multiplayer builder).
function beginMultiplayerDraft() {
  packCollectionFilter = mpDraft.pool || "";
  packDraftMode = true;
  draftPool = [];
  draftPacksOpened = 0;
  draftDeck = {};
  draftAutoOpening = false;
  draftPacksDone = false;
  mpDraft.builderOpen = false;
  const overlay = ensurePackOverlay();
  startPackOpen();
  overlay.hidden = false;
  const again = overlay.querySelector("#packAgain");
  const close = overlay.querySelector("#packClose");
  const skip = overlay.querySelector("#packSkipAll");
  // "Open pack" (individual) is available; the pool tap also reveals.
  again.hidden = false;
  again.textContent = "Open pack";
  again.onclick = draftOpenNextPack;
  // No "Leave draft" during a multiplayer draft: once you're opening packs, your
  // opponent is counting on you, so there's no button to bail and strand them.
  // (The build timer auto-fills + forces the game if someone goes idle.)
  close.hidden = true;
  close.onclick = null;
  if (skip) { skip.hidden = false; skip.textContent = "⏩ Open all packs"; skip.onclick = openAllDraftPacks; }

  // Persistent draft-node watch for the WHOLE draft (pack opening + building):
  // learns the shared start time, tracks the opponent's status, and — because the
  // clock now starts when the FIRST player reaches the builder — forces a slow
  // pack-opener into the builder once time is up so they still get a deck.
  if (mpDraft.unsubDraft) mpDraft.unsubDraft();
  mpDraft.unsubDraft = mpDraft.svc.subscribeToDraft(mpDraft.room, (draft) => {
    const other = mpDraft.slot === "p1" ? "p2" : "p1";
    if (draft.startedAt && !mpDraft.startedAt) mpDraft.startedAt = Number(draft.startedAt);
    mpDraft.opponentInBuilder = Boolean(draft[other]?.inBuilder);
    mpDraft.opponentLocked = Boolean(draft[other]?.locked);
    updateMpDraftStatus();
    maybeForceExpiredDraft();
  });

  // Watch the match so both clients jump into the game once both have locked.
  if (mpDraft.unsubMatch) mpDraft.unsubMatch();
  mpDraft.unsubMatch = mpDraft.svc.subscribeToMatch(mpDraft.room, (match) => {
    if (!match) return;
    const p1 = match.players?.p1, p2 = match.players?.p2;
    const bothReady = p1?.ready && p2?.ready && p1?.deck && p2?.deck;
    if (match.status === "started" || bothReady) enterMpDraftGame();
  });

  // Single timer for the whole draft (drives both the expiry-force during pack
  // opening and the visible countdown once building).
  clearInterval(mpDraft.timer);
  mpDraft.timer = setInterval(tickMpDraftTimer, 500);
}

// If the shared clock is up while a player is STILL opening packs, push them into
// the builder (which immediately auto-fills their deck from their pulls). Prevents
// anyone being stranded on the pack screen past the deadline.
function maybeForceExpiredDraft() {
  if (!mpDraft || mpDraft.builderOpen || !mpDraft.startedAt) return;
  const left = mpDraft.startedAt + DRAFT_MINUTES * 60 * 1000 - Date.now();
  if (left <= 0) skipDraftToBuilder();
}

function leaveMpDraft() {
  teardownMpDraft();
  window.location.href = "index.html?view=multiplayer";
}

function teardownMpDraft() {
  if (!mpDraft) return;
  try { mpDraft.unsubDraft && mpDraft.unsubDraft(); } catch (e) {}
  try { mpDraft.unsubMatch && mpDraft.unsubMatch(); } catch (e) {}
  try { mpDraft.unsubChat && mpDraft.unsubChat(); } catch (e) {}
  clearInterval(mpDraft.timer);
}

// Every "rainbow" leader in the pool — a leader with two or more colours (the
// omni leader has all six). These are the leaders you can draft under; a mono
// colour leader would fight the mixed-colour draft pool. Omni always leads.
function rainbowLeaders() {
  const leaders = (state.cards || []).filter(card =>
    card && card.category === "leader" && !isDraftBanned(card) &&
    Array.isArray(card.colors) &&
    card.colors.filter(color => color && color !== "colorless").length >= 2);
  // Guarantee the omni leader is present even if it isn't in the pool array.
  if (!leaders.some(l => l.omniLeader || l.id === OMNI_LEADER_ID)) {
    const omni = getCard(OMNI_LEADER_ID) || (typeof getOmniLeaderCard === "function" ? getOmniLeaderCard() : null);
    if (omni) leaders.unshift(omni);
  }
  leaders.sort((a, b) => {
    if (a.omniLeader && !b.omniLeader) return -1;
    if (b.omniLeader && !a.omniLeader) return 1;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  return leaders;
}

// Paint the builder's leader slot from mpDraft.leaderId and wire the "Choose
// Rainbow Leader" button.
function renderMpDraftLeaderChoice() {
  const el2 = draftBuilderEl;
  if (!el2) return;
  const host = el2.querySelector("#draftLeader");
  if (!host) return;
  const id = (mpDraft && mpDraft.leaderId) || OMNI_LEADER_ID;
  const leader = getCard(id) || getCard(OMNI_LEADER_ID);
  host.innerHTML =
    `<div class="draft-leader-art">${leader ? cardVisual(leader) : ""}</div>` +
    `<span>Leader: ${leader ? escapeHtml(leader.name) : "Rainbow Leader"}</span>` +
    `<button type="button" class="red-button draft-leader-pick" id="draftLeaderPick">Choose Rainbow Leader</button>`;
  observeLazyImages(host);
  host.querySelector("#draftLeaderPick")?.addEventListener("click", showRainbowLeaderPicker);
}

// A panel of every rainbow leader on the sim; pick one to lead your draft deck.
function showRainbowLeaderPicker() {
  document.getElementById("rainbowLeaderOverlay")?.remove();
  const leaders = rainbowLeaders();
  const currentId = (mpDraft && mpDraft.leaderId) || OMNI_LEADER_ID;

  const overlay = document.createElement("div");
  overlay.id = "rainbowLeaderOverlay";
  overlay.className = "rainbow-leader-overlay";

  const popup = document.createElement("div");
  popup.className = "rainbow-leader-popup";
  popup.innerHTML = `
    <div class="rainbow-leader-head">
      <strong>Choose your Rainbow Leader</strong>
      <input type="text" id="rainbowLeaderSearch" placeholder="Search leaders…" autocomplete="off" spellcheck="false">
      <button type="button" class="red-button" id="rainbowLeaderClose">Close</button>
    </div>
    <div class="rainbow-leader-grid" id="rainbowLeaderGrid"></div>`;
  overlay.appendChild(popup);
  document.body.appendChild(overlay);

  const grid = popup.querySelector("#rainbowLeaderGrid");

  const render = (query) => {
    const term = String(query || "").trim().toLowerCase();
    const shown = term
      ? leaders.filter(l =>
          String(l.name || "").toLowerCase().includes(term) ||
          String(l.cardNumber || "").toLowerCase().includes(term))
      : leaders;
    grid.innerHTML = "";
    if (!shown.length) {
      grid.innerHTML = `<div class="rainbow-leader-empty">No rainbow leaders found.</div>`;
      return;
    }
    shown.forEach(l => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "rainbow-leader-cell" + (l.id === currentId ? " selected" : "");
      cell.setAttribute("data-leader-id", l.id);
      cell.innerHTML =
        `<div class="rainbow-leader-cell-art">${cardVisual(l)}</div>` +
        `<span class="rainbow-leader-cell-name">${escapeHtml(l.name || "Leader")}</span>`;
      cell.addEventListener("click", () => {
        if (mpDraft) mpDraft.leaderId = l.id;
        renderMpDraftLeaderChoice();
        overlay.remove();
      });
      grid.appendChild(cell);
    });
    observeLazyImages(grid);
  };

  render("");
  popup.querySelector("#rainbowLeaderSearch").addEventListener("input", (e) => render(e.target.value));
  popup.querySelector("#rainbowLeaderClose").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
}

// The networked deck builder: shared timer, chat, lock/ready.
function openMultiplayerDraftBuilder() {
  closePack();
  packDraftMode = false;
  clearInterval(draftTimer);   // make sure the solo countdown never runs here

  const el2 = ensureDraftBuilder();
  renderMpDraftLeaderChoice();
  el2.classList.add("mp-draft-builder");
  el2.hidden = false;
  renderDraftBuilder();

  const ready = el2.querySelector("#draftReady");
  if (ready) ready.textContent = "Lock in deck";

  ensureMpDraftChrome(el2);
  mpDraft.builderOpen = true;

  // Announce we're in the builder and start the shared clock NOW — the timer
  // begins as soon as the FIRST player reaches the builder. The draft-node watch
  // + match watch + timer are already running from beginMultiplayerDraft().
  mpDraft.svc.markDraftInBuilder(mpDraft.room, mpDraft.slot)
    .then(() => mpDraft.svc.claimDraftStartIfReady(mpDraft.room))
    .catch(() => {});

  wireMpDraftChat();
  updateMpDraftStatus();
  tickMpDraftTimer();
}

function ensureMpDraftChrome(el2) {
  if (el2.querySelector(".mp-draft-chat")) return;
  const chat = document.createElement("div");
  chat.className = "mp-draft-chat";
  chat.innerHTML = `
    <div class="mp-draft-chat-head">Draft chat</div>
    <div class="mp-draft-chat-log" id="mpDraftChatLog"></div>
    <form class="mp-draft-chat-form" id="mpDraftChatForm">
      <input id="mpDraftChatInput" type="text" maxlength="300" placeholder="Message your opponent…" autocomplete="off">
      <button type="submit" class="red-button">Send</button>
    </form>`;
  // Sit as the third column of the builder's main grid (pool | decklist | chat).
  const main = el2.querySelector(".draft-main");
  (main || el2).appendChild(chat);
}

function wireMpDraftChat() {
  const form = document.getElementById("mpDraftChatForm");
  const input = document.getElementById("mpDraftChatInput");
  const log = document.getElementById("mpDraftChatLog");
  if (form && !form.dataset.wired) {
    form.dataset.wired = "1";
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      mpDraft.svc.sendChatMessage(mpDraft.room, mpDraft.nick, text, mpDraft.slot).catch(() => {});
    });
  }
  if (mpDraft.unsubChat) mpDraft.unsubChat();
  mpDraft.unsubChat = mpDraft.svc.subscribeToChat(mpDraft.room, (messages) => {
    if (!log) return;
    log.innerHTML = messages.map(m => {
      const mine = m.role === mpDraft.slot;
      return `<div class="mp-chat-line${mine ? " mine" : ""}"><span class="mp-chat-who">${escapeHtml(m.sender || "Player")}:</span> ${escapeHtml(m.text || "")}</div>`;
    }).join("");
    log.scrollTop = log.scrollHeight;
  });
}

function mpDraftTotal() {
  return Object.values(draftDeck).reduce((a, b) => a + b, 0);
}

function tickMpDraftTimer() {
  if (!mpDraft) return;
  // Still opening packs: the only job here is to force into the builder if the
  // shared clock (started by whoever got to the builder first) has run out.
  if (!mpDraft.builderOpen) { maybeForceExpiredDraft(); return; }

  const el2 = draftBuilderEl;
  if (!el2 || el2.hidden) return;
  const timerEl = el2.querySelector("#draftTimer");

  if (!mpDraft.startedAt) {
    if (timerEl) timerEl.textContent = "--:--";
    return;
  }
  const end = mpDraft.startedAt + DRAFT_MINUTES * 60 * 1000;
  const left = Math.max(0, end - Date.now());

  // Warnings as each threshold is crossed (once each).
  MP_DRAFT_WARN_MS.forEach(ms => {
    if (ms < DRAFT_MINUTES * 60 * 1000 && left <= ms && !mpDraft.warned.has(ms)) {
      mpDraft.warned.add(ms);
      const mins = Math.round(ms / 60000);
      toast(`⏳ ${mins} minute${mins === 1 ? "" : "s"} left to build your deck.`);
    }
  });

  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  if (timerEl) {
    timerEl.textContent = `${m}:${String(s).padStart(2, "0")}`;
    timerEl.classList.toggle("draft-timer-warn", left <= 60000);
  }

  if (left <= 0) {
    clearInterval(mpDraft.timer);
    mpDraft.timer = null;
    mpTimeoutFinish();
  }
}

function updateMpDraftStatus() {
  const el2 = draftBuilderEl;
  if (!el2 || !mpDraft || !mpDraft.builderOpen) return;
  let status = el2.querySelector("#mpDraftStatus");
  if (!status) {
    status = document.createElement("div");
    status.id = "mpDraftStatus";
    status.className = "mp-draft-status";
    const top = el2.querySelector(".draft-top");
    if (top) top.appendChild(status);
  }
  // Your own live status.
  const youState = mpDraft.locked ? "Locked ✓" : "Building…";
  // Opponent's status, from the shared draft node: locked > building > packs.
  const oppState = mpDraft.opponentLocked
    ? "Locked ✓"
    : (mpDraft.opponentInBuilder ? "Building…" : "Opening packs…");
  const youCls = mpDraft.locked ? "mp-ready" : "mp-waiting";
  const oppCls = mpDraft.opponentLocked ? "mp-ready" : "mp-waiting";
  status.innerHTML =
    `<span class="mp-draft-side ${youCls}">You: ${youState}</span>` +
    `<span class="mp-draft-side ${oppCls}">Opponent: ${escapeHtml(oppState)}</span>`;
}

// Manual Ready button: lock (must be a full 50) or unlock.
function mpToggleLock() {
  if (!mpDraft) return;
  if (mpDraft.locked) { mpUnlockDraft(); return; }
  const total = mpDraftTotal();
  if (total !== DRAFT_DECK_SIZE) {
    toast(`Your deck must be exactly ${DRAFT_DECK_SIZE} cards to lock in (currently ${total}). It'll auto-fill if the timer runs out.`);
    return;
  }
  mpSubmitDeck(false);
}

function mpUnlockDraft() {
  mpDraft.locked = false;
  setMpDraftLockedUI(false);
  mpDraft.svc.setDraftLocked(mpDraft.room, mpDraft.slot, false).catch(() => {});
  mpDraft.svc.setPlayerReady(mpDraft.room, mpDraft.slot, false).catch(() => {});
  updateMpDraftStatus();
}

// Auto-fill any missing cards from this player's OWN pulls, then submit.
function mpTimeoutFinish() {
  if (!mpDraft || mpDraft.locked) return;
  autofillDraftDeckFromPulls();
  renderDraftBuilder();
  toast("Time's up — your deck was filled from your pulls. Starting the match…");
  mpSubmitDeck(true);
}

function autofillDraftDeckFromPulls() {
  const counts = draftPoolCounts();               // [{card, count}] of own pulls
  const bag = [];
  counts.forEach(({ card, count }) => {
    const used = draftDeck[card.id] || 0;
    for (let i = used; i < count; i++) bag.push(card.id);
  });
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  let total = mpDraftTotal();
  while (total < DRAFT_DECK_SIZE && bag.length) {
    const id = bag.pop();
    draftDeck[id] = (draftDeck[id] || 0) + 1;
    total++;
  }
}

function setMpDraftLockedUI(locked) {
  const el2 = draftBuilderEl;
  if (!el2) return;
  const ready = el2.querySelector("#draftReady");
  if (ready) ready.textContent = locked ? "Unlock" : "Lock in deck";
  el2.classList.toggle("mp-draft-locked", locked);   // CSS disables add/remove
}

async function mpSubmitDeck(fromTimeout) {
  if (!mpDraft || mpDraft.submitted && mpDraft.locked) return;
  const total = mpDraftTotal();
  if (!fromTimeout && total !== DRAFT_DECK_SIZE) return;

  const deckText = Object.entries(draftDeck)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => `${q}x${id}`)
    .join("\n");

  const deckData = {
    id: "mp-draft",
    name: "Draft Deck",
    leaderKey: (mpDraft && mpDraft.leaderId) || OMNI_LEADER_ID,
    deckText,
    startingCards: [],
    tokens: []
  };

  mpDraft.locked = true;
  mpDraft.submitted = true;
  setMpDraftLockedUI(true);
  updateMpDraftStatus();

  try {
    await mpDraft.svc.setPlayerDeck(mpDraft.room, mpDraft.slot, deckData);
    await mpDraft.svc.setDraftLocked(mpDraft.room, mpDraft.slot, true);
    await mpDraft.svc.setPlayerReady(mpDraft.room, mpDraft.slot, true);
  } catch (e) {
    // Roll back the lock so the player can retry.
    mpDraft.locked = false;
    mpDraft.submitted = false;
    setMpDraftLockedUI(false);
    updateMpDraftStatus();
    toast("Couldn't submit your deck — check your connection and try again.");
  }
}

function enterMpDraftGame() {
  if (!mpDraft || mpDraft.enteringGame) return;
  mpDraft.enteringGame = true;
  const room = mpDraft.room, slot = mpDraft.slot;
  teardownMpDraft();
  window.location.href = `html/self.html?mode=online&room=${encodeURIComponent(room)}&player=${slot}`;
}

function tableCardVisual(card) {
  if (!card?.imageUrl) return proxyCardMarkup(card?.name || "Empty", card?.cardNumber || "", colorValue(card));
  return `
    <div class="table-card-art">
      <img
        alt="${escapeAttr(card.name)}"
        src="${escapeAttr(card.imageUrl)}"
        data-fallback-name="${escapeAttr(card.name)}"
        data-fallback-number="${escapeAttr(card.cardNumber)}"
        data-fallback-color="${escapeAttr(colorValue(card))}"
      >
    </div>
  `;
}

function proxyCardMarkup(name, number, color) {
  return `
    <div class="proxy-card" style="border-top: 6px solid ${escapeAttr(color)}">
      <strong>${escapeHtml(name)}</strong>
      <small>${escapeHtml(number)}</small>
    </div>
  `;
}

function cardMeta(card) {
  const bits = [
    card.cardNumber,
    capitalize(card.category),
    card.colors.join("/"),
    card.cost !== "" ? `Cost ${card.cost}` : "",
    card.power ? `${card.power} power` : ""
  ].filter(Boolean);
  return bits.join(" - ");
}

function previewCard(card) {
  if (!card) return;
  updatePracticePreview(card);
  el.cardPreview.innerHTML = `
    <div class="preview-layout">
      <div class="card-image">${cardVisual(card)}</div>
      <div>
        <p class="eyebrow">${escapeHtml(card.cardNumber)} - ${escapeHtml(capitalize(card.category))}</p>
        <h2>${escapeHtml(card.name)}</h2>
        <p>${escapeHtml(cardMeta(card))}</p>
        <p class="preview-copy">${escapeHtml(card.effects || "No effect text.")}</p>
      </div>
    </div>
  `;

  // The card art may be a lazy tile (light pool holds no base64) - kick off its
  // load from the cache so the inspected card actually shows its image.
  observeLazyImages(el.cardPreview);

  if (typeof el.cardDialog.showModal === "function") {
    el.cardDialog.showModal();
  }
}

function startPractice() {
  normalizePracticeDeckChoices();
  const playerDeck = practiceDeckSnapshot(state.practiceDecks.player);
  const opponentDeck = practiceDeckSnapshot(state.practiceDecks.opponent);

  if (!isPlayableDeckSnapshot(playerDeck) || !isPlayableDeckSnapshot(opponentDeck)) {
    toast("Pick two playable decks first");
    return;
  }

  // Each board can use its own DON!! deck; fall back to the globally-active one
  // for any board the player didn't pick separately.
  const donSel = getPracticeDonDeckIds();
  const activeDon = getActiveDonDeckId();
  sessionStorage.setItem("custom-cards-sim-practice-decks", JSON.stringify({
    // statsLeader: for a Dual Leader deck, which leader supplies the life + power.
    player: { ...playerDeck, statsLeader: state.practiceStats.player },
    opponent: { ...opponentDeck, statsLeader: state.practiceStats.opponent },
    donDecks: {
      player: donSel.player || activeDon,
      opponent: donSel.opponent || activeDon
    }
  }));
  window.location.href = "html/self.html";
  return;

  state.game = {
    turn: 1,
    active: "player",
    phase: "main",
    playerTurns: { player: 0, opponent: 0 },
    log: "",
    player: createPlayer("Player 1", playerDeck),
    opponent: createPlayer("Player 2", opponentDeck)
  };
  beginTurn("player");
  showView("game");
  renderGame();
}

function endPractice() {
  state.game = null;
  renderGame();
}

function createPlayer(name, deckSnapshot) {
  const leader = createInstance(getCard(deckSnapshot.leaderId));
  const deck = [];
  deckSnapshotEntries(deckSnapshot).forEach(({ card, qty }) => {
    for (let i = 0; i < qty; i += 1) deck.push(createInstance(card));
  });
  shuffle(deck);

  const player = {
    name,
    leader,
    deck,
    life: [],
    hand: [],
    characters: Array(5).fill(null),
    stage: null,
    trash: [],
    don: 0,
    maxDon: 0,
    donDeck: 10
  };

  const lifeCount = Math.max(1, Number(leader.life || 5));
  for (let i = 0; i < lifeCount; i += 1) drawTo(player, "life");
  for (let i = 0; i < 5; i += 1) drawTo(player, "hand");
  return player;
}

function deckSnapshotEntries(snapshot) {
  return Object.entries(snapshot?.deck || {})
    .map(([id, qty]) => ({ card: getCard(id), qty }))
    .filter(entry => entry.card)
    .sort((a, b) => {
      const costA = Number(a.card.cost || 0);
      const costB = Number(b.card.cost || 0);
      return costA - costB || a.card.name.localeCompare(b.card.name);
    });
}

function createInstance(card) {
  return {
    ...card,
    instanceId: crypto.randomUUID(),
    rested: false
  };
}

function drawTo(player, zone) {
  const card = player.deck.shift();
  if (card) player[zone].push(card);
  return card;
}

function beginTurn(playerKey) {
  const game = state.game;
  if (!game) return;
  const player = game[playerKey];
  game.active = playerKey;
  game.phase = "main";
  game.playerTurns[playerKey] += 1;
  if (playerKey === "player" && game.playerTurns[playerKey] > 1) game.turn += 1;

  refreshPlayer(player);
  const isFirstPlayerOpeningTurn = playerKey === "player" && game.playerTurns[playerKey] === 1;
  if (!isFirstPlayerOpeningTurn) drawTo(player, "hand");
  addDonForTurn(player, isFirstPlayerOpeningTurn ? 1 : 2);
  game.log = `${player.name}: Main Phase.`;
}

function refreshPlayer(player) {
  player.leader.rested = false;
  player.characters.forEach(card => {
    if (card) card.rested = false;
  });
  if (player.stage) player.stage.rested = false;
  player.don = player.maxDon;
}

function addDonForTurn(player, count) {
  const amount = Math.min(count, player.donDeck, 10 - player.maxDon);
  player.maxDon += amount;
  player.donDeck -= amount;
  player.don = player.maxDon;
}

function endMainPhase() {
  if (!state.game) return;
  const nextPlayer = state.game.active === "player" ? "opponent" : "player";
  beginTurn(nextPlayer);
  renderGame();
}

function renderGame() {
  const shell = document.querySelector(".practice-shell");
  shell?.classList.toggle("setup-mode", !state.game);
  shell?.classList.toggle("game-running", Boolean(state.game));
  if (el.startGame) el.startGame.hidden = Boolean(state.game);
  if (el.endGame) el.endGame.hidden = !state.game;
  if (el.phaseAction) el.phaseAction.hidden = !state.game;

  if (!state.game) {
    if (el.gameTitle) el.gameTitle.textContent = "Self-practice setup";
    if (el.turnBadge) el.turnBadge.textContent = "";
    if (el.phaseStatus) el.phaseStatus.textContent = "Select decks";
    normalizePracticeDeckChoices();
    setGameLog("Choose decks for both sides, then start the self-test.");
    updatePracticePreview(null);
    el.gameBoard.innerHTML = renderPracticeSetup();
    return;
  }

  if (el.gameTitle) el.gameTitle.textContent = state.deckName || "Practice Game";
  if (el.turnBadge) el.turnBadge.textContent = `Turn ${state.game.turn} - ${state.game[state.game.active].name}`;
  if (el.phaseStatus) el.phaseStatus.textContent = `Turn ${state.game.turn} - ${state.game[state.game.active].name} - Main Phase`;
  setGameLog(state.game.log);
  
  // Use manual board renderer for gameplay
  if (window.manualBoardRenderer) {
    console.log("Rendering manual board...");
    window.manualBoardRenderer.renderGameBoard(state.game);
    
    // Populate hand cards
    const handContainer = document.getElementById("handCards");
    if (handContainer && state.game.player && state.game.player.hand) {
      handContainer.innerHTML = state.game.player.hand
        .map(card => window.manualBoardRenderer.createCardElement(card, "hand"))
        .join("");
    }
  } else {
    console.warn("Manual board renderer not available, using fallback");
    el.gameBoard.innerHTML = renderPracticeBoard(state.game);
  }
}

function renderPracticeSetup() {
  const canStart = isPlayableDeckSnapshot(practiceDeckSnapshot(state.practiceDecks.player))
    && isPlayableDeckSnapshot(practiceDeckSnapshot(state.practiceDecks.opponent));

  return `
    <section class="practice-setup">
      <div class="practice-setup-head">
        <p class="eyebrow">Play vs self test mode</p>
        <h2>Select decks for both boards</h2>
      </div>
      <div class="practice-deck-selectors">
        ${renderPracticeDeckPicker("player", "Player 1 Board")}
        ${renderPracticeDeckPicker("opponent", "Player 2 Board")}
      </div>
      <div class="practice-setup-actions">
        <button type="button" data-start-practice ${canStart ? "" : "disabled"}>Start Game</button>
        <button class="ghost" type="button" data-open-builder>Open Deck Builder</button>
      </div>
    </section>
  `;
}

// DON!! deck <option>s for the lobby dropdowns — Standard plus every saved DON!!
// deck, with the currently-active one selected. Selecting one sets the active
// DON!! deck the game reads at start (no more in-game pop-up).
function renderDonDeckOptions(selectedId) {
  const active = selectedId !== undefined ? selectedId : getActiveDonDeckId();
  const opts = [`<option value="" ${active ? "" : "selected"}>Standard DON!! (10)</option>`];
  getDonDecks().filter(d => d && Array.isArray(d.cards) && d.cards.length).forEach(d => {
    opts.push(`<option value="${escapeAttr(d.id)}" ${d.id === active ? "selected" : ""}>${escapeHtml(d.name || "DON!! deck")} (${d.cards.length})</option>`);
  });
  return opts.join("");
}

function renderPracticeDeckPicker(key, label) {
  const options = practiceDeckOptions();
  const selected = state.practiceDecks[key];
  const snapshot = practiceDeckSnapshot(selected);
  const leader = getCard(snapshot?.leaderId);
  const mainCount = deckSnapshotCount(snapshot?.deck);
  // Dual Leader deck: show both leaders and let the player pick the stats leader.
  const leader2 = (snapshot?.dualLeader && snapshot?.leaderId2) ? getCard(snapshot.leaderId2) : null;
  const statsChoice = state.practiceStats[key] === "2" ? "2" : "1";
  const statsPicker = leader2 ? `
      <label class="practice-don-label practice-stats-label">
        <span>Stats leader <small>(its life &amp; power apply to both)</small></span>
        <select data-practice-stats="${escapeAttr(key)}">
          <option value="1" ${statsChoice === "1" ? "selected" : ""}>${escapeHtml(leader?.name || "Leader 1")}</option>
          <option value="2" ${statsChoice === "2" ? "selected" : ""}>${escapeHtml(leader2.name)}</option>
        </select>
      </label>` : "";

  return `
    <article class="practice-deck-card">
      <label>
        <span>${escapeHtml(label)}</span>
        <select data-practice-deck="${escapeAttr(key)}">
          ${practiceOptionsHtml(options, selected)}
        </select>
      </label>
      <label class="practice-don-label">
        <span>DON!! deck</span>
        <select data-practice-don-deck="${escapeAttr(key)}">${renderDonDeckOptions(getPracticeDonDeckIds()[key] || getActiveDonDeckId())}</select>
      </label>
      ${statsPicker}
      <div class="practice-deck-summary">
        <div class="practice-leader-preview">${leader ? cardVisual(leader) : `<div class="empty">No leader</div>`}</div>
        ${leader2 ? `<div class="practice-leader-preview practice-leader-preview-2">${cardVisual(leader2)}</div>` : ""}
        <div>
          <strong>${escapeHtml(snapshot?.name || "No deck selected")}</strong>
          <span>${leader ? escapeHtml(leader.name) : "No leader selected"}${leader2 ? ` + ${escapeHtml(leader2.name)}` : ""}</span>
          <small>${mainCount}/50 main deck</small>
        </div>
      </div>
    </article>
  `;
}

function renderPracticeBoard(game) {
  return `
    <svg id="attackArrowOverlay" class="attack-arrow-overlay" aria-hidden="true"></svg>
    <div class="hand opponent-hand" id="player2Hand">${renderHand(game.opponent, "opponent")}</div>
    ${renderPlayArea(game.opponent, "opponent", game)}
    ${renderPlayArea(game.player, "player", game)}
    <div class="hand player-hand" id="player1Hand">${renderHand(game.player, "player")}</div>
  `;
}

function renderPlayArea(player, key, game = state.game) {
  const isActive = game && key === game.active;
  const leaderMarkup = player.leader
    ? `<div class="leader-card" data-preview-card="${escapeAttr(player.leader.id)}">${tableCardVisual(player.leader)}${renderKeywordBadges(player.leader)}</div>`
    : `<div class="empty-zone area-placeholder"></div>`;

  return `
    <section class="play-area ${key === "opponent" ? "opponent-area" : "player-area"}">
      <div class="character-area">
        ${player.characters.map((card, index) => renderBoardSlot(card, key, "characters", index)).join("")}
      </div>

      <div class="life-area">
        ${renderLifeCounter(player.life.length)}
      </div>

      <div class="area leader-area">
        ${isActive ? `<div class="active-player-dot"></div>` : ""}
        ${leaderMarkup}
      </div>
      <div class="area stage-area">${player.stage ? renderBoardSlot(player.stage, key, "stage", 0) : ""}</div>
      <div class="area deck-area">${renderCardPile(player.deck.length, "Deck", CARD_BACK_IMAGE)}</div>

      <div class="area don-deck-area">${renderCardPile(player.donDeck, "DON!! Deck", DON_DECK_IMAGE)}</div>
      <div class="area don-area">${renderDonArea(player)}</div>
      <button class="area trash-area" type="button" data-view-trash="${key}">${renderTrashPile(player)}</button>
    </section>
  `;
}

function renderLifeCounter(count) {
  const life = Math.max(0, count || 0);
  return `
    <div class="life-heart ${life === 1 ? "low-life" : ""} ${life === 0 ? "empty-life" : ""}" aria-label="${life} life">
      <span>${life}</span>
    </div>
  `;
}

function renderCardPile(count, label, image) {
  const stack = Math.min(4, Math.max(1, count || 0));
  return `
    <div class="card-pile" aria-label="${escapeAttr(label)}">
      ${Array.from({ length: stack }, (_, index) => `
        <img class="pile-card" src="${escapeAttr(image)}" alt="" style="--stack-index: ${index}">
      `).join("")}
      <span>${count}</span>
    </div>
  `;
}

function renderDonArea(player) {
  const donCards = Math.max(0, player.maxDon || player.don || 0);
  if (!donCards) {
    return `
      <div class="don-field-empty">
        <img src="${DON_CARD_IMAGE}" alt="">
        <span>${player.don}/${player.maxDon}</span>
      </div>
    `;
  }

  return `
    <div class="don-field">
      ${Array.from({ length: donCards }, (_, index) => `
        <img class="don-card-mini ${index >= player.don ? "rested-don" : ""}" src="${DON_CARD_IMAGE}" alt="DON!!">
      `).join("")}
      <span>${player.don}/${player.maxDon}</span>
    </div>
  `;
}

function renderTrashPile(player) {
  const lastCard = player.trash[player.trash.length - 1];
  return `
    <div class="trash-pile">
      ${lastCard ? tableCardVisual(lastCard) : `<span class="trash-empty"></span>`}
      <span>${player.trash.length}</span>
    </div>
  `;
}

function renderHand(player, key) {
  return player.hand.length
    ? player.hand.map(card => renderHandCard(card, key)).join("")
    : `<div class="empty">Hand is empty.</div>`;
}

function renderBoardSlot(card, playerKey, zone, index) {
  if (!card) {
    return `
      <div class="character-slot empty-zone">
      </div>
    `;
  }
  return `
    <div class="character-slot zone ${card.rested ? "rested" : ""}" data-player-key="${playerKey}" data-zone="${zone}" data-index="${index}" data-preview-card="${escapeAttr(card.id)}">
      ${tableCardVisual(card)}
      ${renderKeywordBadges(card)}
      <div class="zone-actions">
        <button class="ghost" type="button" data-board-action="rest">Rest</button>
        <button class="ghost danger" type="button" data-board-action="trash">Trash</button>
      </div>
    </div>
  `;
}

function renderHandCard(card, playerKey) {
  return `
    <div class="hand-card" title="${escapeAttr(card.name)}" data-preview-card="${escapeAttr(card.id)}">
      ${cardVisual(card)}
      <button class="play-card-btn" type="button" data-play-card="${escapeAttr(card.instanceId)}" data-player-key="${playerKey}">Play ${displayCost(card)}</button>
    </div>
  `;
}

function renderKeywordBadges(card) {
  const keywords = cardKeywords(card);
  if (!keywords.length) return "";
  return `
    <div class="keyword-tags">
      ${keywords.map(keyword => `<span class="keyword-tag ${escapeAttr(keyword.className)}">${escapeHtml(keyword.label)}</span>`).join("")}
    </div>
  `;
}

function cardKeywords(card) {
  const normalizeKeyword = keyword => String(keyword || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  const values = new Set((card?.keywords || []).map(normalizeKeyword));
  const text = `${card?.effects || ""} ${(card?.keywords || []).join(" ")}`.toLowerCase();
  const hasCharacterRush = values.has("rushcharacters") || /\b(?:rush\s*:\s*characters?|characters?\s*:\s*rush)\b/i.test(text);
  const checks = [
    { key: "blocker", label: "Blocker", className: "blocker", test: () => values.has("blocker") || /\bblocker\b/.test(text) },
    { key: "rushCharacters", label: "Rush:Character", className: "rush", test: () => hasCharacterRush },
    { key: "rush", label: "Rush", className: "rush", test: () => values.has("rush") || (/\brush\b/.test(text) && !hasCharacterRush) },
    { key: "doubleAttack", label: "2x Attack", className: "double-attack", test: () => values.has("doubleattack") || /double attack/.test(text) },
    { key: "banish", label: "Banish", className: "banish", test: () => values.has("banish") || /\bbanish\b/.test(text) },
    { key: "unblockable", label: "Unblockable", className: "unblockable", test: () => values.has("unblockable") || /\bunblockable\b/.test(text) }
  ];

  return checks.filter(check => check.test()).map(({ label, className }) => ({ label, className }));
}

function setGameLog(message) {
  if (!el.gameLogMessages) return;
  el.gameLogMessages.innerHTML = `<div class="log-message">${escapeHtml(message || "No actions yet.")}</div>`;
}

let practicePreviewToken = 0;
function updatePracticePreview(card) {
  if (!el.previewImage || !el.previewPlaceholder) return;
  const token = ++practicePreviewToken;

  if (!card) {
    el.previewImage.hidden = true;
    el.previewImage.removeAttribute("src");
    el.previewPlaceholder.hidden = false;
    el.previewPlaceholder.textContent = "Hover a card to preview it";
    return;
  }

  // Show the player's chosen art (alt art if they've cycled to one), not just
  // the base image.
  const previewSrc = preferredCardImageUrl(card);
  if (previewSrc) {
    el.previewImage.hidden = false;
    el.previewImage.src = previewSrc;
    el.previewImage.alt = card.name;
    el.previewPlaceholder.hidden = true;
    return;
  }

  el.previewImage.hidden = true;
  el.previewImage.removeAttribute("src");
  el.previewPlaceholder.hidden = false;
  el.previewPlaceholder.textContent = `${card.name} - ${card.cardNumber}`;
  // The chosen art lives in the cache: fill it in unless another card was
  // previewed meanwhile.
  if (card.__storageKey) {
    resolveCardImageUrl(card).then(url => {
      if (!url || token !== practicePreviewToken) return;
      el.previewImage.hidden = false;
      el.previewImage.src = url;
      el.previewImage.alt = card.name;
      el.previewPlaceholder.hidden = true;
    });
  }
}

function activePlayer() {
  return state.game ? state.game[state.game.active] : null;
}

function handleDraw() {
  const player = activePlayer();
  if (!player) return;
  const card = drawTo(player, "hand");
  state.game.log = card ? `${player.name} drew ${card.name}.` : `${player.name} tried to draw from an empty deck.`;
  renderGame();
}

function handleAddDon() {
  const player = activePlayer();
  if (!player) return;
  player.maxDon = Math.min(10, player.maxDon + 1);
  player.don = player.maxDon;
  state.game.log = `${player.name} set DON to ${player.don}/${player.maxDon}.`;
  renderGame();
}

function handlePassTurn() {
  if (!state.game) return;
  state.game.active = state.game.active === "player" ? "opponent" : "player";
  if (state.game.active === "player") state.game.turn += 1;
  state.game.log = `${state.game[state.game.active].name}'s turn.`;
  renderGame();
}

function playFromHand(playerKey, instanceId) {
  if (!state.game) return;
  if (state.game.active !== playerKey || state.game.phase !== "main") {
    toast("You can only play cards during your Main Phase");
    return;
  }
  const player = state.game[playerKey];
  const index = player.hand.findIndex(card => card.instanceId === instanceId);
  if (index < 0) return;

  const [card] = player.hand.splice(index, 1);
  const cost = Number(card.cost || 0);
  if (cost > player.don) {
    player.hand.splice(index, 0, card);
    toast(`Need ${cost} active DON!!`);
    renderGame();
    return;
  }
  player.don -= cost;

  if (card.category === "character") {
    const slot = player.characters.findIndex(value => !value);
    if (slot === -1) {
      player.hand.splice(index, 0, card);
      player.don += cost;
      toast("No open character slots");
      renderGame();
      return;
    }
    player.characters[slot] = card;
    state.game.log = `${player.name} played ${card.name}.`;
  } else if (card.category === "stage") {
    if (player.stage) player.trash.push(player.stage);
    player.stage = card;
    state.game.log = `${player.name} set ${card.name} as stage.`;
  } else {
    player.trash.push(card);
    state.game.log = `${player.name} used ${card.name} and sent it to trash.`;
  }

  renderGame();
}

function showTrash(playerKey) {
  if (!state.game) return;
  const player = state.game[playerKey];
  el.cardPreview.innerHTML = `
    <div class="trash-viewer">
      <h2>${escapeHtml(player.name)} Trash</h2>
      <div class="trash-card-grid">
        ${player.trash.length
          ? player.trash.slice().reverse().map(card => `
            <button class="trash-card-view" type="button" data-trash-preview="${escapeAttr(card.id)}">
              ${cardVisual(card)}
            </button>
          `).join("")
          : `<div class="empty">Trash is empty.</div>`}
      </div>
    </div>
  `;
  if (typeof el.cardDialog.showModal === "function") el.cardDialog.showModal();
}

function updateBoardCard(target, action) {
  if (!state.game) return;
  const player = state.game[target.dataset.playerKey];
  const zone = target.dataset.zone;
  const index = Number(target.dataset.index);
  const card = zone === "stage" ? player.stage : player.characters[index];
  if (!card) return;

  if (action === "rest") {
    card.rested = !card.rested;
    state.game.log = `${player.name} ${card.rested ? "rested" : "set active"} ${card.name}.`;
  }

  if (action === "trash") {
    if (zone === "stage") player.stage = null;
    else player.characters[index] = null;
    player.trash.push(card);
    state.game.log = `${player.name} moved ${card.name} to trash.`;
  }

  renderGame();
}

function shuffle(cards) {
  for (let index = cards.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [cards[index], cards[swapIndex]] = [cards[swapIndex], cards[index]];
  }
}

function colorValue(card) {
  const color = card?.colors?.[0] || "colorless";
  return {
    red: "var(--red)",
    green: "var(--green)",
    blue: "var(--blue)",
    purple: "var(--purple)",
    yellow: "var(--yellow)",
    black: "#6f7986"
  }[color] || "var(--accent)";
}

function capitalize(value) {
  return String(value || "").charAt(0).toUpperCase() + String(value || "").slice(1);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

// Toasts share one fixed-position stack. Previously each was individually
// pinned to the bottom-right, so two at once landed on top of each other and
// both became unreadable.
function toastStack() {
  let stack = document.querySelector(".toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "toast-stack";
    document.body.appendChild(stack);
  }
  return stack;
}

function toast(message) {
  const stack = toastStack();

  // Repeating the same message just restarts its timer instead of stacking a
  // duplicate on top.
  const existing = [...stack.children].find(node => node.dataset.message === message);
  if (existing) {
    clearTimeout(Number(existing.dataset.timer));
    existing.dataset.timer = String(setTimeout(() => existing.remove(), 2600));
    return;
  }

  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  node.dataset.message = message;
  stack.appendChild(node);

  // Keep the stack short so a burst of saves can't fill the screen.
  while (stack.children.length > 3) stack.firstElementChild.remove();

  node.dataset.timer = String(setTimeout(() => node.remove(), 2600));
}

function bindEvents() {
  document.addEventListener("error", event => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !target.dataset.fallbackName) return;
    const wrapper = document.createElement("div");
    wrapper.innerHTML = proxyCardMarkup(
      target.dataset.fallbackName,
      target.dataset.fallbackNumber,
      target.dataset.fallbackColor || "var(--accent)"
    ).trim();
    target.replaceWith(wrapper.firstElementChild);
  }, true);

  el.viewButtons.forEach(button => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });

  setupHotkeysView();

  // Home cards that just do what another control already does (they "click" the
  // control named in data-forward-click), so there's one code path for each.
  document.querySelectorAll("[data-forward-click]").forEach(button => {
    button.addEventListener("click", () => {
      document.getElementById(button.dataset.forwardClick)?.click();
    });
  });

  document.querySelectorAll("[data-open-self]").forEach(button => {
    button.addEventListener("click", () => {
      window.location.href = "html/self.html";
    });
  });

  [
    el.categoryFilter,
    el.colorFilter,
    el.costFilter,
    el.powerFilter,
    el.counterFilter,
    el.rarityFilter,
    el.blockFilter
  ].forEach(input => {
    input.addEventListener("input", renderCardGrid);
  });

  el.filterQuick.addEventListener("input", () => {
    el.searchInput.value = el.filterQuick.value;
  });

  el.filterQuick.addEventListener("keydown", event => {
    if (event.key === "Enter") renderCardGrid();
  });

  el.searchInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      el.filterQuick.value = el.searchInput.value;
      renderCardGrid();
    }
  });

  // AND / OR buttons (v304, like Car D. Kaizoku's): type && or || into the
  // search box where the cursor is. mousedown keeps the box focused, so the
  // cursor position is still known when the click lands.
  document.querySelectorAll("[data-search-op]").forEach(button => {
    button.addEventListener("mousedown", event => event.preventDefault());
    button.addEventListener("click", () => insertSearchOperator(button.dataset.searchOp));
  });

  el.runSearch.addEventListener("click", () => {
    el.filterQuick.value = el.searchInput.value;
    renderCardGrid();
  });

  el.deckName.addEventListener("input", () => {
    state.deckName = el.deckName.value.trim();
    // Saved as you type: the browser doesn't refill this box on Back any more
    // (autocomplete="off"), so a name typed before any card change would be lost.
    persistDraft();
    renderHome();
    renderBuilder();
  });

  el.cardGrid.addEventListener("click", event => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    const article = event.target.closest(".card-tile");
    if (!article) return;
    // On touch devices, tapping the card ART (not one of the little buttons) adds
    // 4 copies (or sets the leader). The per-card buttons are tiny and hard to hit
    // on a phone, and adding a playset is the common action.
    if (!action && document.documentElement.classList.contains("touch-device")) {
      addFourToDeck(article.dataset.id);
      return;
    }
    if (!action) return;
    // Prefer the tile's unique key so the RIGHT card is previewed/edited/deleted
    // even when another collection shares this card's number.
    const card = getCardByKey(article.dataset.cardKey) || getCard(article.dataset.id);
    if (!card) return;
    if (action === "preview" || action === "inspect") previewCard(card);
    if (action === "add") addToDeck(card.id);
    if (action === "edit") openCardForEditing(card);
    if (action === "delete") deleteImportedCard(card);
  });

  el.cardGrid.addEventListener("contextmenu", event => {
    const article = event.target.closest(".card-tile");
    if (!article) return;
    event.preventDefault();
    addFourToDeck(article.dataset.id);
  });

  // Hovering a card in the collection shows a large preview on the left,
  // so you don't have to click Inspect to read it. Delegated so it covers
  // every tile without per-card listeners.
  let hoverToken = 0;
  const showHoverPreview = (article, pointerX) => {
    if (!el.builderHoverPreview || !article) return;
    // Library tiles carry a unique data-card-key (number + collection); resolve
    // by that first so hovering shows the exact card, not a same-numbered one in
    // another collection. Deck-list rows fall back to data-id / data-card-id.
    const card = getCardByKey(article.dataset.cardKey)
      || getCard(article.dataset.id || article.dataset.cardId);
    if (!card) { hideHoverPreview(); return; }

    // Position the preview on the side AWAY from the hovered card, so it never
    // covers that card's Edit / + buttons.
    const cardX = pointerX ?? article.getBoundingClientRect().left;
    const onLeftHalf = cardX < window.innerWidth / 2;
    el.builderHoverPreview.style.left = onLeftHalf ? "auto" : "16px";
    el.builderHoverPreview.style.right = onLeftHalf ? "16px" : "auto";
    el.builderHoverPreviewImg.alt = card.name || "";

    const direct = preferredCardImageUrl(card);
    if (direct) {
      el.builderHoverPreviewImg.src = direct;
      el.builderHoverPreview.hidden = false;
      return;
    }
    // Light pool card: its art lives in the cache. Show the panel now and fill
    // the image in once it loads; a token guards against a fast hover landing on
    // a different card before this resolves.
    if (card.__storageKey) {
      const token = ++hoverToken;
      el.builderHoverPreview.hidden = false;
      resolveCardImageUrl(card).then(url => {
        if (token !== hoverToken) return;   // moved on to another card
        if (url) el.builderHoverPreviewImg.src = url;
        else hideHoverPreview();
      });
      return;
    }
    hideHoverPreview();
  };
  function hideHoverPreview() {
    if (el.builderHoverPreview) el.builderHoverPreview.hidden = true;
  }
  el.cardGrid.addEventListener("mouseover", event => {
    showHoverPreview(event.target.closest(".card-tile"), event.clientX);
  });
  el.cardGrid.addEventListener("mouseleave", hideHoverPreview);
  // Hovering a card you've already added to the deck shows the same big preview.
  el.deckList?.addEventListener("mouseover", event => {
    const row = event.target.closest("[data-card-id]");
    if (row) showHoverPreview(row, event.clientX);
    else hideHoverPreview();
  });
  el.deckList?.addEventListener("mouseleave", hideHoverPreview);

  // The leader sits in its own slot (not the deck list), so wire the same
  // hover-to-zoom there — otherwise you could preview every card but the leader.
  el.leaderSlot?.addEventListener("mouseover", event => {
    const row = event.target.closest("[data-card-id]");
    if (row) showHoverPreview(row, event.clientX);
    else hideHoverPreview();
  });
  el.leaderSlot?.addEventListener("mouseleave", hideHoverPreview);

  el.deckList.addEventListener("click", event => {
    const startEl = event.target.closest("[data-start]");
    if (startEl) { openStartMenu(startEl.dataset.start, startEl); return; }
    const addId = event.target.closest("[data-add]")?.dataset.add;
    if (addId) { addToDeck(addId); return; }
    const removeId = event.target.closest("[data-remove]")?.dataset.remove;
    if (removeId) { removeFromDeck(removeId); return; }
    const inspectId = event.target.closest("[data-inspect]")?.dataset.inspect;
    if (inspectId) { previewCard(getCard(inspectId)); return; }
    // Eyeglass removed: tapping the card art opens the preview. This is the
    // touch-friendly way to zoom, since hover doesn't fire on a phone/tablet.
    const artNode = event.target.closest(".mini-card-art");
    if (artNode) {
      const row = artNode.closest("[data-card-id]");
      if (row) previewCard(getCard(row.dataset.cardId));
    }
  });

  el.tokenList?.addEventListener("click", event => {
    const removeId = event.target.closest("[data-remove]")?.dataset.remove;
    if (removeId) removeFromDeck(removeId);
    const inspectId = event.target.closest("[data-inspect]")?.dataset.inspect;
    if (inspectId) previewCard(getCard(inspectId));
  });

  el.leaderSlot.addEventListener("click", event => {
    if (event.target.closest("[data-clear-leader]")) {
      // Removing the leader clears the whole deck - its cards were chosen around
      // that leader's colours, so they no longer belong. Confirm only when there
      // is actually a deck to lose, so an empty builder just resets silently.
      const hasCards = deckMainCount() > 0 || state.tokens.length > 0;
      if (hasCards && !confirm("Remove the leader and clear the entire deck?")) return;

      state.leaderId = "";
      state.leaderId2 = "";
      state.deck = {};
      state.tokens = [];
      saveDeck();
    }
    const inspectId = event.target.closest("[data-inspect]")?.dataset.inspect;
    if (inspectId) previewCard(getCard(inspectId));
  });

  // Second leader slot (Dual Leader format). Clearing it only drops leader 2 and
  // prunes cards that no longer match either leader's colours — leader 1's deck stays.
  el.leaderSlot2?.addEventListener("click", event => {
    if (event.target.closest("[data-clear-leader]")) {
      state.leaderId2 = "";
      pruneDeckForLeader();
      saveDeck();
      return;
    }
    const inspectId = event.target.closest("[data-inspect]")?.dataset.inspect;
    if (inspectId) previewCard(getCard(inspectId));
  });

  // Dual Leader toggle: turning it off drops the 2nd leader and prunes its cards.
  el.dualLeaderToggle?.addEventListener("change", event => {
    state.dualLeader = event.target.checked;
    if (!state.dualLeader && state.leaderId2) {
      state.leaderId2 = "";
      pruneDeckForLeader();
    }
    saveDeck();
  });

  // Unrestricted: any colour may go in the deck. Turning it off takes out the
  // cards that don't match the leader(s) - asks first when there are some.
  el.unrestrictedToggle?.addEventListener("change", event => {
    if (event.target.checked) {
      state.unrestricted = true;
      saveDeck();
      return;
    }
    state.unrestricted = false;
    const off = getCard(state.leaderId)
      ? Object.keys(state.deck).filter(id => { const card = getCard(id); return card && !canCardJoinLeader(card); })
      : [];
    const copies = off.reduce((sum, id) => sum + (state.deck[id] || 0), 0);
    if (copies && !confirm(`Turn off Unrestricted? ${copies} card${copies === 1 ? "" : "s"} that ${copies === 1 ? "doesn't" : "don't"} match your leader's colours will be taken out of this deck.`)) {
      state.unrestricted = true;
      event.target.checked = true;
      return;
    }
    pruneDeckForLeader();
    saveDeck();
  });

  el.allowAnyDeckSize?.addEventListener("change", () => {
    try { localStorage.setItem(ALLOW_ANY_DECK_SIZE_KEY, el.allowAnyDeckSize.checked ? "1" : "0"); } catch (e) {}
    syncPush(ALLOW_ANY_DECK_SIZE_KEY);
    renderAll();
  });

  // Drag the bar at the top of the deck area to resize it; the "Lock deck height"
  // switch keeps that size (otherwise the automatic per-width layout is used).
  // Both the height and the locked flag are remembered per device.
  (function setupDeckResizer() {
    const win = document.querySelector(".builder-window");
    const main = document.querySelector(".builder-main");
    const deckTable = document.querySelector(".deck-table");
    const resizer = document.getElementById("builderResizer");
    const lockBox = document.getElementById("lockDeckSizeToggle");
    if (!win || !main || !deckTable || !resizer || !lockBox) return;

    const H_KEY = "cc_builder_deck_h";
    const LOCK_KEY = "cc_builder_deck_locked";
    const SET_KEY = "cc_builder_deck_set"; // a custom size has been chosen at least once
    let locked = false;
    let hasSize = false;
    let deckH = 320;
    try { locked = localStorage.getItem(LOCK_KEY) === "1"; } catch (e) {}
    try { hasSize = localStorage.getItem(SET_KEY) === "1"; } catch (e) {}
    try { deckH = Number(localStorage.getItem(H_KEY)) || 320; } catch (e) {}

    // `deck-sized` = a custom size has been set, so apply it (and keep it — it's
    // saved). `size-locked` = the switch is on: the drag handle is disabled so the
    // size can't be changed until you unlock. Everything persists across sessions.
    const applyVar = () => win.style.setProperty("--builder-deck-h", `${deckH}px`);
    const refresh = () => {
      win.classList.toggle("deck-sized", hasSize);
      win.classList.toggle("size-locked", locked);
      lockBox.checked = locked;
    };
    applyVar();
    refresh();

    const save = () => {
      try {
        localStorage.setItem(H_KEY, String(deckH));
        localStorage.setItem(LOCK_KEY, locked ? "1" : "0");
        localStorage.setItem(SET_KEY, hasSize ? "1" : "0");
      } catch (e) {}
    };

    // The Lock switch only enables/disables dragging — it never changes the size.
    lockBox.addEventListener("change", () => {
      locked = lockBox.checked;
      refresh();
      save();
    });

    // Drag the resizer to set the deck height. Disabled entirely while locked
    // (the handle also has pointer-events:none, but guard here too). Once you drag,
    // the size is applied and saved.
    let dragging = false;
    const clampH = (h) => {
      const mainH = (main.getBoundingClientRect().height / pageZoom()) || 600;
      return Math.max(90, Math.min(mainH - 90, h));
    };
    const onMove = (e) => {
      if (!dragging) return;
      if (e.cancelable) e.preventDefault();
      const y = e.touches ? e.touches[0].clientY : e.clientY;
      deckH = Math.round(clampH((main.getBoundingClientRect().bottom - y) / pageZoom()));
      applyVar();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      win.classList.remove("resizing");
      hasSize = true;
      save(); // remember the size across sessions
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onUp);
      queueDeckTableResize?.();
    };
    const onDown = (e) => {
      if (locked) return; // can't resize while locked
      if (e.cancelable) e.preventDefault();
      dragging = true;
      win.classList.add("deck-sized", "resizing");
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("touchmove", onMove, { passive: false });
      window.addEventListener("touchend", onUp);
    };
    resizer.addEventListener("mousedown", onDown);
    resizer.addEventListener("touchstart", onDown, { passive: false });
  })();

  // "Bigger cards" switch: enlarge every card in the Deck Builder - the search
  // grid and the deck (leader too). Toggles a class on the builder window (the
  // CSS widens the columns) and remembers the choice per device.
  (function setupBiggerCards() {
    const win = document.querySelector(".builder-window");
    const box = document.getElementById("biggerCardsToggle");
    if (!win || !box) return;
    const KEY = "cc_builder_cards_big";
    let big = false;
    try { big = localStorage.getItem(KEY) === "1"; } catch (e) {}
    const apply = () => {
      win.classList.toggle("cards-big", big);
      box.checked = big;
    };
    apply();
    box.addEventListener("change", () => {
      big = box.checked;
      apply();
      try { localStorage.setItem(KEY, big ? "1" : "0"); } catch (e) {}
      queueDeckTableResize();   // bigger deck cards need a taller deck area
    });
  })();

  el.clearDeck.addEventListener("click", clearDeck);
  el.clearDeckHome.addEventListener("click", clearDeck);
  el.quickBuild.addEventListener("click", autoFillDeck);
  el.saveDeck?.addEventListener("click", saveDeckToLibrary);
  el.saveDeckMini.addEventListener("click", saveDeckToLibrary);
  el.exportDeck?.addEventListener("click", openDeckExport);
  el.exportDeckImage?.addEventListener("click", exportDeckImage);
  el.copyDeckImage?.addEventListener("click", copyDeckImage);
  el.printDeck?.addEventListener("click", openPrintDeckModal);
  el.importDeck?.addEventListener("click", openDeckImport);
  setupDeckToolMenus();
  el.deckShareCopy?.addEventListener("click", copyDeckShareText);
  el.deckShareLoad?.addEventListener("click", () => {
    if (importDeckFromText(el.deckShareText?.value || "")) closeDeckSharePanels();
  });
  el.closeDeckShare?.addEventListener("click", closeDeckSharePanels);
  el.collectionBack?.addEventListener("click", closeCollection);
  el.collectionEdit?.addEventListener("click", () => openCollectionEditor(state.activeCollection));
  el.collectionGuessTypes?.addEventListener("click", () => openTypeGuesser(state.activeCollection));
  // "View All" lifts the leader-first / leader-colour restriction so every card
  // in the collection shows, even before (or regardless of) a chosen leader.
  el.viewAllToggle?.addEventListener("click", () => {
    state.viewAll = !state.viewAll;
    renderCardGrid();
  });
  setupCustomImages();
  setupPageSizeSetting();
  el.resetFilters.addEventListener("click", () => {
    el.searchInput.value = "";
    el.filterQuick.value = "";
    el.categoryFilter.value = "";
    el.colorFilter.value = "";
    el.costFilter.value = "";
    el.powerFilter.value = "";
    el.counterFilter.value = "";
    el.rarityFilter.value = "";
    el.blockFilter.value = "";
    document.querySelectorAll("[data-color-shortcut]").forEach(wedge => wedge.classList.remove("selected"));
    renderCardGrid();
  });
  el.clearSearch?.addEventListener("click", () => {
    el.searchInput.value = "";
    el.filterQuick.value = "";
    renderCardGrid();
  });
  // Colour wheel: each click turns a colour on or off, so a two-colour or
  // rainbow leader's cards can be browsed together (v301).
  document.querySelectorAll("[data-color-shortcut]").forEach(button => {
    button.addEventListener("click", () => {
      const picked = new Set((el.colorFilter.value || "").split(",").filter(Boolean));
      const color = button.dataset.colorShortcut;
      if (picked.has(color)) picked.delete(color); else picked.add(color);
      el.colorFilter.value = [...picked].join(",");
      document.querySelectorAll("[data-color-shortcut]").forEach(wedge => {
        wedge.classList.toggle("selected", picked.has(wedge.dataset.colorShortcut));
      });
      renderCardGrid();
    });
  });
  document.querySelectorAll("[data-search-mode]").forEach(button => {
    button.addEventListener("click", () => {
      state.searchMode = button.dataset.searchMode;
      document.querySelectorAll("[data-search-mode]").forEach(modeButton => {
        modeButton.classList.toggle("active", modeButton === button);
      });
      renderCardGrid();
    });
  });
  document.querySelectorAll("[data-sort-field]").forEach(button => {
    button.addEventListener("click", () => {
      state.sortField = button.dataset.sortField;
      document.querySelectorAll("[data-sort-field]").forEach(sortButton => {
        sortButton.classList.toggle("active", sortButton === button);
      });
      renderCardGrid();
    });
  });
  el.showSearchTips.addEventListener("click", () => el.searchTipsDialog.showModal());
  el.closeSearchTips.addEventListener("click", () => el.searchTipsDialog.close());
  el.openCardImport?.addEventListener("click", openCardImportDialog);
  el.closeCardImport?.addEventListener("click", () => el.cardImportDialog.close());
  el.cardImportForm?.addEventListener("submit", importCardFromForm);
  el.clearImportedCards?.addEventListener("click", clearImportedCards);
  el.importCategory?.addEventListener("change", () => {
    el.importCost.placeholder = el.importCategory.value === "leader"
      ? "Life total"
      : "Cost";
  });
  el.savedDecksTab.addEventListener("click", () => {
    renderSavedDecks();
    el.savedDecksPanel.hidden = false;
    if (el.cardCreationPanel) el.cardCreationPanel.hidden = true;
  });
  el.closeSavedDecks.addEventListener("click", () => {
    el.savedDecksPanel.hidden = true;
  });
  el.savedDecksSort?.addEventListener("change", () => {
    window.setDeckSortMode?.(el.savedDecksSort.value);
    renderSavedDecks();
    renderGame();
  });

  el.newDeckFolder?.addEventListener("click", () => {
    if (createDeckFolder()) renderSavedDecks();
  });
  el.savedDeckList.addEventListener("change", event => {
    const select = event.target.closest("[data-deck-folder]");
    if (!select) return;
    const deck = savedDecks()[Number(select.dataset.deckFolder)];
    if (!deck) return;
    const folderId = select.value === "__new" ? createDeckFolder() : select.value;
    if (select.value === "__new" && !folderId) { renderSavedDecks(); return; }   // cancelled
    moveDeckToFolder(deck.name, folderId);
    renderSavedDecks();
  });

  el.savedDeckList.addEventListener("click", event => {
    const foldId = event.target.closest("[data-folder-fold]")?.dataset.folderFold;
    if (foldId) {
      const data = deckFolderData();
      const folded = new Set(data.hidden || []);
      if (folded.has(foldId)) folded.delete(foldId); else folded.add(foldId);
      window.saveDeckFolders?.({ ...data, hidden: [...folded] });
      renderSavedDecks();
      return;
    }
    const renameId = event.target.closest("[data-folder-rename]")?.dataset.folderRename;
    if (renameId) { renameDeckFolder(renameId); renderSavedDecks(); return; }
    const deleteFolderId = event.target.closest("[data-folder-delete]")?.dataset.folderDelete;
    if (deleteFolderId) { deleteDeckFolder(deleteFolderId); renderSavedDecks(); return; }
    const deleteIndex = event.target.closest("[data-delete-deck]")?.dataset.deleteDeck;
    if (deleteIndex !== undefined) {
      deleteNamedDeck(Number(deleteIndex));
      return;
    }
    const index = event.target.closest("[data-load-deck]")?.dataset.loadDeck;
    if (index !== undefined) loadNamedDeck(Number(index));
  });
  // The Card Importer (formerly the Card Creator) lives inside the Deck Builder:
  // this tab, and the "Card Importer" button in the new layout's top bar.
  el.cardCreationTab?.addEventListener("click", () => {
    initializeCardCreation();
    if (el.savedDecksPanel) el.savedDecksPanel.hidden = true;
    if (el.donDeckPanel) el.donDeckPanel.hidden = true;
    el.cardCreationPanel.hidden = false;
    // Also: new cards default into the collection you're browsing, and an
    // unfinished draft is offered back.
    onCreationPanelOpened();
  });
  // (Back / Cancel / Clear are wired in bindCreationUi.)

  // DON!! decks tab
  el.donDeckTab?.addEventListener("click", () => {
    if (el.savedDecksPanel) el.savedDecksPanel.hidden = true;
    if (el.cardCreationPanel) el.cardCreationPanel.hidden = true;
    if (el.donDeckPanel) el.donDeckPanel.hidden = false;
    openDonDeckScreen();
  });
  el.closeDonDeck?.addEventListener("click", () => {
    if (el.donDeckPanel) el.donDeckPanel.hidden = true;
  });
  // Add a DON!! card to the shared pool.
  el.addDonCardBtn?.addEventListener("click", showAddDonCardForm);
  el.cancelAddDonCard?.addEventListener("click", hideAddDonCardForm);
  el.addDonCardForm?.addEventListener("submit", saveDonCard);
  // Pool: add a card to the deck being built, or delete it from the pool.
  el.donCardPool?.addEventListener("click", event => {
    const addId = event.target.closest("[data-add-donpool]")?.dataset.addDonpool;
    if (addId) { addDonCardToBuild(addId); return; }
    const delId = event.target.closest("[data-del-donpool]")?.dataset.delDonpool;
    if (delId) { deleteDonCard(delId); return; }
  });
  // Current build: remove a card by its slot index.
  el.donDeckCurrent?.addEventListener("click", event => {
    const idx = event.target.closest("[data-remove-donbuild]")?.dataset.removeDonbuild;
    if (idx !== undefined) removeDonCardFromBuild(Number(idx));
  });
  el.saveDonDeck?.addEventListener("click", saveDonDeck);
  el.clearDonDeckBuild?.addEventListener("click", clearDonBuild);
  el.cancelDonDeckEdit?.addEventListener("click", resetDonBuild);
  el.importDonDeck?.addEventListener("click", importDonDeckFromText);
  el.donDeckList?.addEventListener("click", event => {
    const useId = event.target.closest("[data-use-don]")?.dataset.useDon;
    if (useId !== undefined) { useDonDeck(useId); return; }
    const editId = event.target.closest("[data-edit-don]")?.dataset.editDon;
    if (editId) { editDonDeck(editId); return; }
    const exportId = event.target.closest("[data-export-don]")?.dataset.exportDon;
    if (exportId) { exportDonDeck(exportId); return; }
    const deleteId = event.target.closest("[data-delete-don]")?.dataset.deleteDon;
    if (deleteId) { deleteDonDeck(deleteId); return; }
  });
  el.cardCreationForm?.addEventListener("submit", saveCreatedCard);
  el.creationImage?.addEventListener("change", previewCreationImage);
  el.creationImageUrl?.addEventListener("change", previewCreationImageUrl);
  el.creationAddAltArt?.addEventListener("click", () => addAltArtRow());

  // OCR toggle inside the Card Creator, kept in sync with the home-screen
  // "Enable Automatic Card Scanning" checkbox (same localStorage key).
  const creationOcrToggle = document.getElementById("creationOcrToggle");
  const homeOcrToggle = document.getElementById("setOcrEnabled");
  if (creationOcrToggle) {
    creationOcrToggle.checked = getOcrEnabled();
    creationOcrToggle.addEventListener("change", () => {
      localStorage.setItem("optcgOcrEnabled", String(creationOcrToggle.checked));
      syncPush("optcgOcrEnabled");
      if (homeOcrToggle) homeOcrToggle.checked = creationOcrToggle.checked;
    });
    homeOcrToggle?.addEventListener("change", () => {
      creationOcrToggle.checked = homeOcrToggle.checked;
    });
  }
  bindCreationUi();
  el.startGame?.addEventListener("click", startPractice);
  el.startPracticeTop?.addEventListener("click", startPractice);
  el.endGame?.addEventListener("click", endPractice);
  el.phaseAction?.addEventListener("click", endMainPhase);
  el.drawCard?.addEventListener("click", handleDraw);
  el.addDon?.addEventListener("click", handleAddDon);
  el.passTurn?.addEventListener("click", handlePassTurn);
  el.closePreview.addEventListener("click", () => el.cardDialog.close());

  el.gameBoard.addEventListener("click", event => {
    if (event.target.closest("[data-start-practice]")) {
      startPractice();
      return;
    }

    if (event.target.closest("[data-open-builder]")) {
      showView("builder");
      return;
    }

    const trashButton = event.target.closest("[data-view-trash]");
    if (trashButton) {
      showTrash(trashButton.dataset.viewTrash);
      return;
    }

    const playButton = event.target.closest("[data-play-card]");
    if (playButton) {
      playFromHand(playButton.dataset.playerKey, playButton.dataset.playCard);
      return;
    }

    const actionButton = event.target.closest("[data-board-action]");
    const boardCard = event.target.closest("[data-player-key][data-zone]");
    if (actionButton && boardCard) updateBoardCard(boardCard, actionButton.dataset.boardAction);
  });

  el.cardPreview.addEventListener("click", event => {
    const trashPreviewId = event.target.closest("[data-trash-preview]")?.dataset.trashPreview;
    if (!trashPreviewId) return;
    previewCard(getCard(trashPreviewId));
  });

  el.gameBoard.addEventListener("change", event => {
    // Per-board DON!! deck picker (one per deck on the practice setup).
    const donSelect = event.target.closest("[data-practice-don-deck]");
    if (donSelect) { setPracticeDonDeckId(donSelect.dataset.practiceDonDeck, donSelect.value); return; }
    // Dual Leader: which leader supplies the stats for this board.
    const statsSelect = event.target.closest("[data-practice-stats]");
    if (statsSelect) {
      state.practiceStats[statsSelect.dataset.practiceStats] = statsSelect.value === "2" ? "2" : "1";
      return;
    }
    const select = event.target.closest("[data-practice-deck]");
    if (!select) return;
    state.practiceDecks[select.dataset.practiceDeck] = select.value;
    renderGame();
  });

  el.gameBoard.addEventListener("mouseover", event => {
    const previewNode = event.target.closest("[data-preview-card]");
    if (!previewNode) return;
    updatePracticePreview(getCard(previewNode.dataset.previewCard));
  });
}

// Fill every collection <select> (card creation, JSON import) with the fixed
// set of collections. Called once at startup.
function populateCollectionSelects() {
  [
    el.creationCollection,
    document.querySelector("#untapBatchCollection")
  ].forEach(select => {
    if (!select) return;
    const keep = select.value;
    select.innerHTML = addableCollectionOptions(keep);
    select.value = keep && canAddToCollection(keep) ? keep : "";
  });
}

// Signing in/out changes which collections you can add to. The username (which
// editor lists use) arrives a moment after the account itself.
document.addEventListener("cc-account-change", () => {
  populateCollectionSelects();
  setTimeout(populateCollectionSelects, 2500);
});

// =====================================================================
// Untap custom-card JSON importer
// =====================================================================
// Reads an "untap-custom-card-import" export, maps each card in `cards[]`
// into this sim's card schema, and lets the user review/edit/deselect before
// anything is saved. The original Untap object is preserved verbatim under
// importSource so no field is ever lost, and the Untap `id` is kept as a stable
// external id (untapId) used for duplicate detection.

const untapEl = {};
let untapReview = { meta: null, entries: [] };

function cacheUntapEls() {
  [
    "untapImportDialog", "openUntapImport", "closeUntapImport",
    "untapPickStep", "untapReviewStep", "untapSummaryStep",
    "untapFileInput", "untapPickError",
    "untapSourceInfo", "untapSelCount", "untapBatchCollection",
    "untapSelectAll", "untapSelectNone", "untapReviewList",
    "untapBackToPick", "untapDoImport", "untapSummaryList", "untapSummaryDone"
  ].forEach(id => { untapEl[id] = document.getElementById(id); });
}

// A readable, deterministic card number derived from the Untap id, so a
// re-import of the same card yields the same number (which is what makes the
// Replace path actually overwrite rather than duplicate).
function makeUntapCardNumber(setCode, untapId) {
  const prefix = String(setCode || "CUS").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "CUS";
  const short = String(untapId || "").replace(/[^a-fA-F0-9]/g, "").slice(0, 5).toUpperCase() || "00000";
  return `${prefix}-${short}`;
}

function untapNumeric(value) {
  if (value === "" || value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? n : "";
}

function untapIsoDate(ms) {
  const n = Number(ms);
  if (!n) return "";
  try { return new Date(n).toISOString(); } catch { return ""; }
}

// Map ONE raw Untap card into this sim's card shape (pre-normalizeCard).
function mapUntapCardToSim(raw, sourceMeta) {
  const fields = raw.fields || {};
  const meta = raw.meta || {};
  const images = raw.images || {};
  const text = raw.text || {};

  const untapId = String(raw.id || (crypto.randomUUID ? crypto.randomUUID() : Date.now()));
  const setCode = String(raw.set || fields.setName || "").trim();
  const category = normalizeCategory(meta.type || fields.cardType || raw.type);
  // Prefer the stable Untap-rendered image. The Discord `front` URLs carry
  // expiry params (ex/is/hm) and stop loading after a while, so they're only a
  // fallback. Some exports put the image at the top level (imageUrl/front_image)
  // instead of an images{} object, so read those too.
  const imageCandidates = [
    images.untapRendered, images.preferred, images.front, images.back,
    raw.imageUrl, raw.front_image, raw.image
  ];
  // The importer embeds permanent `data:` copies of images (they can't expire).
  // Always prefer one if present, regardless of which field it landed in, so a
  // stale remote URL in an earlier-listed field can never shadow it.
  const image = imageCandidates.find(url => typeof url === "string" && url.startsWith("data:"))
    || imageCandidates.find(url => typeof url === "string" && url) || "";
  const effect = String(text.front || fields.effect || "").trim();
  // meta.attribute is an array; fields.attribute is a single string.
  const attribute = Array.isArray(meta.attribute)
    ? meta.attribute.filter(Boolean).join(", ")
    : String(fields.attribute || "");
  const cardNumber = String(fields.cardNumber || "").trim() || makeUntapCardNumber(setCode, untapId);

  // Preserve the source card for re-import/debugging, but drop any embedded
  // `data:` image bytes from the copy - the canonical image already lives in
  // `image`, and keeping a second full-size copy here would double the stored
  // size of every imported card.
  const preservedRaw = stripDataUrlsFromImport(raw);

  return {
    // Use the CARD NUMBER as the id (like built-in cards) so the game's
    // getCardById(cardNumber) resolves it. The Untap uuid is kept as untapId.
    id: cardNumber,
    cardNumber,
    // Stable external id from Untap - used to detect duplicates on re-import.
    untapId,
    name: raw.name || "Unnamed Card",
    category,
    cardType: category,
    // OPTCG "type" line is the subtype(s); Untap stores it in fields.subtype
    // (fields.cardType is the GAME, "opcg", not the card's type).
    type: String(fields.subtype || "").trim(),
    subtype: String(fields.subtype || "").trim(),
    color: String(fields.color || "").trim(),
    cost: category === "leader" ? "" : untapNumeric(fields.cost),
    life: category === "leader" ? untapNumeric(fields.life) : "",
    power: untapNumeric(fields.power),
    counter: untapNumeric(fields.counter),
    attribute,
    rarity: String(raw.rarity || fields.rarity || "").trim(),
    effect,
    trigger: String(fields.trigger || "").trim(),
    donEffect: String(fields.donEffect || "").trim(),
    artist: String(fields.artist || "").trim(),
    creator: String(raw.creator || sourceMeta?.creator || "").trim(),
    setName: String(fields.setName || setCode).trim(),
    setCodeHint: setCode,
    printType: String(raw.printType || "").trim(),
    image,
    imported: true,
    importedAt: new Date().toISOString(),
    addedAt: untapIsoDate(raw.timestamps?.added),
    lastEditedAt: untapIsoDate(raw.timestamps?.lastEdited),
    // Preserve EVERYTHING from the source so no unknown field is ever lost.
    importSource: {
      format: sourceMeta?.format || null,
      formatVersion: sourceMeta?.formatVersion || null,
      source: sourceMeta?.source || null,
      exportedAt: sourceMeta?.exportedAt || null,
      card: preservedRaw
    }
  };
}

// Return a shallow clone of an imported card record with any embedded `data:`
// image URLs blanked out, so preserving the source doesn't store a second copy
// of every (potentially large) inlined image.
function stripDataUrlsFromImport(raw) {
  if (!raw || typeof raw !== "object") return raw;
  const isData = value => typeof value === "string" && value.startsWith("data:");
  const clone = { ...raw };
  if (clone.images && typeof clone.images === "object") {
    const images = { ...clone.images };
    for (const key of Object.keys(images)) {
      if (isData(images[key])) images[key] = "";
    }
    if (Array.isArray(clone.images.candidates)) {
      images.candidates = clone.images.candidates.filter(url => !isData(url));
    }
    clone.images = images;
  }
  ["imageUrl", "front_image", "image", "imageDataUrl", "preferredImageUrl"].forEach(key => {
    if (isData(clone[key])) clone[key] = "";
  });
  return clone;
}

// Parse the file text into { meta, cards[] }, tolerating a few shapes: the
// documented { cards: [...] }, a bare array, or a single card object.
function parseUntapFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error("That file isn't valid JSON.");
  }

  let cards;
  let meta = null;
  if (Array.isArray(data)) {
    cards = data;
  } else if (Array.isArray(data.cards)) {
    cards = data.cards;
    meta = {
      format: data.format,
      formatVersion: data.formatVersion,
      exportedAt: data.exportedAt,
      source: data.source,
      creator: data.source?.creator
    };
  } else if (data && (data.id || data.name || data.fields)) {
    cards = [data];
  } else {
    throw new Error("No cards found in that file (expected a \"cards\" array).");
  }

  if (!cards.length) throw new Error("That file has an empty cards list.");
  return { meta, cards };
}

// Does this mapped card already exist in the pool *in the same collection*? A
// card is a duplicate only when its number AND collection match, so importing a
// number that also exists in another collection is NOT a clash - both are kept.
// The Untap id match is likewise scoped to the same collection.
function findExistingCardForImport(card) {
  const untapId = card.untapId;
  const number = String(card.cardNumber || card.id || "").trim().toLowerCase();
  const collection = String(card.collection || "").trim().toLowerCase();
  return state.cards.find(existing => {
    if (String(existing.collection || "").trim().toLowerCase() !== collection) return false;
    if (untapId && existing.untapId && existing.untapId === untapId) return true;
    return String(existing.cardNumber || existing.id || "").trim().toLowerCase() === number;
  }) || null;
}

// Recompute whether every review entry clashes with the pool and reset its
// default action. Called after a collection change, since the clash depends on
// which collection each card is going into.
function refreshUntapDupFlags() {
  untapReview.entries.forEach(entry => {
    const dup = findExistingCardForImport(entry.card);
    entry.dup = dup;
    // Keep an explicit user choice; otherwise default new clashes to "skip" and
    // clear a stale "skip/replace" once a card no longer clashes.
    if (!dup) { if (entry.action === "skip" || entry.action === "replace") entry.action = "add"; }
    else if (entry.action === "add") entry.action = "skip";
  });
}

function untapEntryInvalid(entry) {
  return !String(entry.card.name || "").trim() || !String(entry.card.image || "").trim();
}

function openUntapImport() {
  cacheUntapEls();
  if (!untapEl.untapImportDialog) return;
  untapReview = { meta: null, entries: [] };
  showUntapStep("pick");
  if (untapEl.untapFileInput) untapEl.untapFileInput.value = "";
  if (untapEl.untapPickError) untapEl.untapPickError.hidden = true;
  // Default the batch collection to whatever the browser is currently showing.
  if (untapEl.untapBatchCollection) {
    populateCollectionSelects();
    untapEl.untapBatchCollection.value = canAddToCollection(state.activeCollection) ? state.activeCollection : "";
  }
  untapEl.untapImportDialog.showModal();
}

function showUntapStep(step) {
  if (untapEl.untapPickStep) untapEl.untapPickStep.hidden = step !== "pick";
  if (untapEl.untapReviewStep) untapEl.untapReviewStep.hidden = step !== "review";
  if (untapEl.untapSummaryStep) untapEl.untapSummaryStep.hidden = step !== "summary";
}

async function handleUntapFile(file) {
  if (!file) return;
  if (untapEl.untapPickError) untapEl.untapPickError.hidden = true;

  let parsed;
  try {
    const text = await file.text();
    parsed = parseUntapFile(text);
  } catch (error) {
    if (untapEl.untapPickError) {
      untapEl.untapPickError.textContent = error.message;
      untapEl.untapPickError.hidden = false;
    }
    return;
  }

  const batchCollection = untapEl.untapBatchCollection ? untapEl.untapBatchCollection.value : (state.activeCollection || "");
  untapReview.meta = parsed.meta;
  untapReview.entries = parsed.cards.map(raw => {
    const card = mapUntapCardToSim(raw, parsed.meta);
    card.collection = canAddToCollection(batchCollection) ? normalizeCollectionSlug(batchCollection) : "";
    const dup = findExistingCardForImport(card);
    return { card, include: true, dup, action: dup ? "skip" : "add", editing: false };
  });

  if (untapEl.untapSourceInfo) {
    const creator = parsed.meta?.creator || untapReview.entries[0]?.card.creator || "";
    untapEl.untapSourceInfo.textContent =
      `${parsed.cards.length} card${parsed.cards.length === 1 ? "" : "s"}` +
      (creator ? ` from ${creator}` : "");
  }
  showUntapStep("review");
  renderUntapReview();
}

function untapStatChips(card) {
  const chips = [];
  chips.push(card.category);
  if (card.category === "leader") {
    if (card.life !== "") chips.push(`${card.life} life`);
  } else if (card.cost !== "") {
    chips.push(`${card.cost} cost`);
  }
  if (card.power !== "") chips.push(`${card.power} power`);
  if (card.counter !== "") chips.push(`+${card.counter}`);
  if (card.color) chips.push(card.color);
  return chips.filter(Boolean);
}

function renderUntapReview() {
  const list = untapEl.untapReviewList;
  if (!list) return;
  list.innerHTML = "";

  const collectionOptions = addableCollectionOptions("");
  const collectionOptionsChosen = CARD_COLLECTIONS
    .filter(entry => canAddToCollection(entry.slug))
    .map(entry => `<option value="${escapeAttr(entry.slug)}">${escapeHtml(entry.name)}</option>`)
    .join("");

  // Heads-up BEFORE importing: pictures on expiring links get copied permanently
  // at import time, and any that can't be copied are held back (not saved blank).
  const expiringCount = untapReview.entries.filter(entry => isExpiringImageUrl(entry.card.image)).length;
  if (expiringCount) {
    const banner = document.createElement("div");
    banner.className = "untap-expiring-banner";
    const plural = expiringCount !== 1;
    banner.innerHTML = `<strong>⏳ ${expiringCount} card${plural ? "s use" : " uses a"} temporary picture link${plural ? "s" : ""}.</strong> ` +
      `${plural ? "They expire" : "It expires"} within a day, so the importer will save a permanent copy of ${plural ? "each picture" : "the picture"} now. ` +
      `If a copy can't be made, ${plural ? "that card is" : "the card is"} <em>not</em> imported (so you never get blank cards) and ${plural ? "is" : "is"} listed at the end. ` +
      `This can take a while for big batches — keep this window open.`;
    list.appendChild(banner);
  }

  untapReview.entries.forEach((entry, index) => {
    const card = entry.card;
    const invalid = untapEntryInvalid(entry);
    const expiring = !invalid && isExpiringImageUrl(card.image);
    const row = document.createElement("div");
    row.className = "untap-card" + (entry.include ? "" : " is-excluded") + (invalid ? " is-invalid" : "");
    row.dataset.index = String(index);

    const setLabel = card.setName || card.setCodeHint || "—";
    const chips = untapStatChips(card).map(chip => `<span class="untap-chip">${escapeHtml(String(chip))}</span>`).join("");

    const dupBadge = entry.dup
      ? `<div class="untap-dup">
           <span class="untap-dup-tag">Already in pool</span>
           <label><input type="radio" name="untap-dup-${index}" value="skip" ${entry.action === "skip" ? "checked" : ""}> Skip</label>
           <label title="Replaces the card with this one. Its alt arts are kept."><input type="radio" name="untap-dup-${index}" value="replace" ${entry.action === "replace" ? "checked" : ""}> Replace</label>
         </div>`
      : "";

    row.innerHTML = `
      <label class="untap-include">
        <input type="checkbox" class="untap-include-box" ${entry.include ? "checked" : ""} ${invalid ? "disabled" : ""}>
      </label>
      <div class="untap-thumb">
        ${card.image
          ? `<img src="${escapeAttr(card.image)}" alt="" loading="lazy" onerror="this.classList.add('untap-thumb-fail')">`
          : `<span class="untap-thumb-none">No image</span>`}
      </div>
      <div class="untap-info">
        <strong class="untap-name">${escapeHtml(card.name || "Unnamed Card")}</strong>
        <span class="untap-set">${escapeHtml(setLabel)} · ${escapeHtml(card.cardNumber)}</span>
        <div class="untap-chips">${chips}</div>
        ${invalid ? `<span class="untap-invalid-note">Missing name or image — can't import</span>` : ""}
        ${!invalid && entry.include && !canAddToCollection(card.collection) ? `<span class="untap-invalid-note">Choose a collection for this card (one you own, edit, or that nobody owns)</span>` : ""}
        ${expiring ? `<span class="untap-expiring-note">⏳ Temporary picture link — copied permanently on import</span>` : ""}
        ${dupBadge}
      </div>
      <div class="untap-row-actions">
        <label class="untap-col-select">Collection
          <select class="untap-col">${canAddToCollection(card.collection) ? collectionOptionsChosen : collectionOptions}</select>
        </label>
        <button type="button" class="ghost untap-edit-btn">${entry.editing ? "Done" : "Edit"}</button>
        <button type="button" class="ghost untap-del-btn" title="Remove from this import">✕</button>
      </div>
      <div class="untap-edit-panel" ${entry.editing ? "" : "hidden"}></div>
    `;

    row.querySelector(".untap-col").value = canAddToCollection(card.collection) ? card.collection : "";
    if (entry.editing) row.querySelector(".untap-edit-panel").innerHTML = untapEditFields(card);

    list.appendChild(row);
  });

  updateUntapSelCount();
}

function untapEditFields(card) {
  const field = (label, key, type = "text") =>
    `<label>${label}<input data-edit="${key}" type="${type}" value="${escapeAttr(card[key] ?? "")}"></label>`;
  return `
    <div class="untap-edit-grid">
      ${field("Name", "name")}
      ${field("Card #", "cardNumber")}
      <label>Type
        <select data-edit="category">
          ${["leader", "character", "event", "stage", "token"]
            .map(cat => `<option value="${cat}" ${card.category === cat ? "selected" : ""}>${cat}</option>`).join("")}
        </select>
      </label>
      ${field("Colors", "color")}
      ${field(card.category === "leader" ? "Life" : "Cost", card.category === "leader" ? "life" : "cost", "number")}
      ${field("Power", "power", "number")}
      ${field("Counter", "counter", "number")}
      ${field("Attribute", "attribute")}
      ${field("Subtype", "subtype")}
      ${field("Rarity", "rarity")}
    </div>
    <label class="untap-edit-effect">Effect<textarea data-edit="effect" rows="2">${escapeHtml(card.effect || "")}</textarea></label>
  `;
}

function updateUntapSelCount() {
  const selected = untapReview.entries.filter(e => e.include && !untapEntryInvalid(e)).length;
  const homeless = untapReview.entries.filter(e => e.include && !untapEntryInvalid(e) && !canAddToCollection(e.card.collection)).length;
  if (untapEl.untapSelCount) untapEl.untapSelCount.textContent = `${selected} selected${homeless ? ` · ${homeless} need a collection` : ""}`;
}

// One delegated handler for the whole review list (checkboxes, edits, buttons).
function handleUntapReviewEvent(event) {
  const row = event.target.closest(".untap-card");
  if (!row) return;
  const index = Number(row.dataset.index);
  const entry = untapReview.entries[index];
  if (!entry) return;

  if (event.target.matches(".untap-include-box")) {
    entry.include = event.target.checked;
    row.classList.toggle("is-excluded", !entry.include);
    updateUntapSelCount();
  } else if (event.target.matches('input[type="radio"]')) {
    entry.action = event.target.value;
  } else if (event.target.matches(".untap-col")) {
    entry.card.collection = event.target.value ? normalizeCollectionSlug(event.target.value) : "";
    // The clash check is per-collection, so re-evaluate this row and refresh the
    // badge/skip-replace controls.
    refreshUntapDupFlags();
    renderUntapReview();
  } else if (event.target.matches("[data-edit]")) {
    applyUntapEdit(entry, event.target);
  }
}

function applyUntapEdit(entry, input) {
  const key = input.dataset.edit;
  let value = input.value;
  if (["cost", "life", "power", "counter"].includes(key)) {
    value = value === "" ? "" : untapNumeric(value);
  }
  if (key === "category") {
    entry.card.category = normalizeCategory(value);
    entry.card.cardType = entry.card.category;
    return;
  }
  entry.card[key] = value;
}

function handleUntapReviewClick(event) {
  const row = event.target.closest(".untap-card");
  if (!row) return;
  const index = Number(row.dataset.index);
  const entry = untapReview.entries[index];
  if (!entry) return;

  if (event.target.matches(".untap-edit-btn")) {
    entry.editing = !entry.editing;
    renderUntapReview();
  } else if (event.target.matches(".untap-del-btn")) {
    untapReview.entries.splice(index, 1);
    renderUntapReview();
  }
}

function setAllUntapIncluded(included) {
  untapReview.entries.forEach(entry => {
    entry.include = included && !untapEntryInvalid(entry);
  });
  renderUntapReview();
}

async function runUntapImport() {
  const summary = { imported: 0, replaced: 0, skipped: 0, invalid: 0, failed: 0, deviceOnly: 0, altsKept: 0, altsUnread: [] };
  const toImport = [];

  untapReview.entries.forEach(entry => {
    if (untapEntryInvalid(entry)) { summary.invalid++; return; }
    if (!entry.include) { summary.skipped++; return; }
    if (entry.dup && entry.action === "skip") { summary.skipped++; return; }
    toImport.push(entry);
  });

  const homeless = toImport.filter(entry => !canAddToCollection(entry.card.collection));
  if (homeless.length) {
    toast(`Choose a collection for ${homeless.length} card${homeless.length === 1 ? "" : "s"} first ("Add all to" at the top). You can only add cards to collections you own or edit, or ones nobody owns.`);
    untapEl.untapBatchCollection?.focus();
    return;
  }

  if (untapEl.untapDoImport) {
    untapEl.untapDoImport.disabled = true;
    untapEl.untapDoImport.textContent = "Importing…";
  }

  summary.imageStored = 0;
  summary.imageKept = 0;
  // Cards whose picture couldn't be copied AND sits on a link that expires on its
  // own. Saving those would create cards that go blank within a day, so they are
  // held back and listed in the summary instead.
  summary.imageBlocked = [];

  // Copy every picture that isn't already embedded, a few at a time, while any
  // expiring token is still valid. Done up front so the save loop below is fast.
  const needCopy = toImport.filter(entry => !String(entry.card.image || "").startsWith("data:"));
  const copies = await storeImagesPermanently(
    needCopy.map(entry => entry.card.image),
    (finished, total) => {
      if (untapEl.untapDoImport) untapEl.untapDoImport.textContent = `Saving pictures ${finished}/${total}…`;
    }
  );
  needCopy.forEach((entry, index) => { entry.storedImage = copies[index]; });

  let done = 0;
  const savedKeys = [];   // storage keys of the cards that reached the shared library
  for (const entry of toImport) {
    done++;
    if (untapEl.untapDoImport) {
      untapEl.untapDoImport.textContent = `Saving card ${done}/${toImport.length}…`;
    }

    let card = entry.card;
    if (!String(card.image || "").startsWith("data:")) {
      if (entry.storedImage) {
        card = { ...card, image: entry.storedImage };
        summary.imageStored++;
      } else if (isExpiringImageUrl(card.image)) {
        // Don't save a card that is guaranteed to lose its picture.
        summary.imageBlocked.push(card.name || card.cardNumber || "Unnamed card");
        continue;
      } else {
        // A normal long-lived link (e.g. untap.in): keep it, but tell the user.
        summary.imageKept++;
      }
    }

    // Replacing a card keeps its id (decks store ids): an older import of the same
    // card may have a different one than a fresh import would give it.
    if (entry.dup && entry.action === "replace" && entry.dup.id
        && String(entry.dup.cardNumber) === String(card.cardNumber) && entry.dup.id !== card.id) {
      card = { ...card, id: entry.dup.id };
    }

    // Replacing a card (a new picture, say) used to wipe its alt arts: the JSON
    // never has them, and the card was saved exactly as the file said (v304 fix).
    // Keep the alt arts the card already has, unless the file brings its own.
    if (entry.dup && entry.action === "replace") {
      const incoming = (Array.isArray(card.altArts) ? card.altArts : []).filter(Boolean);
      if (!incoming.length) {
        const kept = await storedAltArtsOf(entry.dup);
        if (kept === null) {
          // Couldn't read them just now: leave the old card alone rather than lose them.
          summary.altsUnread.push(card.name || card.cardNumber || "Unnamed card");
          continue;
        }
        if (kept.length) {
          card = { ...card, altArts: kept, altArt: kept[0] };
          summary.altsKept++;
        }
      }
    }

    [card] = await compressImportedCardImages([card]);
    const ok = await publishSingleCard(card);
    if (!ok) { summary.failed++; continue; }
    // "local" means the shared library couldn't be reached - the card is on THIS
    // device only, so it won't work in multiplayer or for anyone else.
    if (ok === "local") summary.deviceOnly++;
    if (entry.dup && entry.action === "replace") summary.replaced++;
    else summary.imported++;
    if (ok !== "local") savedKeys.push(projectCardKey(card));
  }

  if (untapEl.untapDoImport) {
    untapEl.untapDoImport.disabled = false;
    untapEl.untapDoImport.textContent = "Import selected";
  }

  await loadCardPool();
  showUntapSummary(summary);
  autoGuessTypesFor(savedKeys);   // in the background
}

// The alt arts a card in the pool already has. The pool copy can hold them as
// links, or only know HOW MANY there are (__altCount) - then the stored card is
// read. null = they exist but couldn't be read (offline?).
async function storedAltArtsOf(card) {
  if (!card) return [];
  const listOf = (c) => (Array.isArray(c?.altArts) ? c.altArts
    : (c?.altArts && typeof c.altArts === "object") ? Object.values(c.altArts)
    : (c?.altArt ? [c.altArt] : [])).filter(Boolean);
  const inMemory = listOf(card);
  const expected = Number(card.__altCount) || 0;
  if (!expected || !card.__storageKey) return inMemory;
  try {
    const library = await getCardLibrary();
    const stored = library && library.getCachedCard ? await library.getCachedCard(card.__storageKey) : null;
    return stored ? listOf(stored) : null;
  } catch (_) {
    return null;
  }
}

function showUntapSummary(summary) {
  const list = untapEl.untapSummaryList;
  if (list) {
    const rows = [
      ["Imported", summary.imported],
      ["Replaced", summary.replaced],
      ["Skipped", summary.skipped],
      ["Invalid", summary.invalid]
    ];
    if (summary.imageStored) rows.push(["Images saved permanently", summary.imageStored]);
    const blocked = Array.isArray(summary.imageBlocked) ? summary.imageBlocked : [];
    if (blocked.length) rows.push(["NOT imported (picture link expires)", blocked.length]);
    if (summary.failed) rows.push(["Failed to save", summary.failed]);
    if (summary.altsKept) rows.push(["Alt arts kept on replaced cards", summary.altsKept]);
    const altsUnread = Array.isArray(summary.altsUnread) ? summary.altsUnread : [];
    if (altsUnread.length) rows.push(["NOT replaced (alt arts couldn't be loaded)", altsUnread.length]);
    list.innerHTML = rows
      .map(([label, count]) => `<li><span>${label}</span><strong>${count}</strong></li>`)
      .join("");
    // Spell out WHICH cards were held back and what to do - this is the case that
    // used to slip through silently and leave blank cards behind.
    if (blocked.length) {
      const shown = blocked.slice(0, 12).map(escapeHtml).join(", ");
      const more = blocked.length > 12 ? ` …and ${blocked.length - 12} more` : "";
      const alert = document.createElement("li");
      alert.className = "untap-summary-warn";
      const one = blocked.length === 1;
      alert.innerHTML = `<span>⛔ ${blocked.length} card${one ? " was" : "s were"} NOT imported: ` +
        `${one ? "its picture uses a temporary link that stops" : "their pictures use temporary links that stop"} working within a day, ` +
        `and a permanent copy couldn't be made (${shown}${more}). Saving ${one ? "it" : "them"} would have left ${one ? "a blank card" : "blank cards"}. ` +
        `Re-export ${one ? "it" : "them"} from the share link with the LATEST importer extension (v0.3.1 or newer — ` +
        `older copies don't save the pictures) while the link is still fresh, then import again.</span>`;
      list.appendChild(alert);
    }
    // Warn if some images couldn't be permanently stored - those still rely on an
    // external link that may expire.
    if (summary.imageKept) {
      const note = document.createElement("li");
      note.className = "untap-summary-warn";
      note.innerHTML = `<span>⚠ ${summary.imageKept} image${summary.imageKept === 1 ? "" : "s"} couldn't be saved permanently ` +
        `(the source couldn't be reached) — those still use a link that may expire. Try importing those again.</span>`;
      list.appendChild(note);
    }
    // Loud warning if the shared library couldn't be reached - those cards won't
    // work in multiplayer. Tells the user to check their connection and re-import.
    if (summary.deviceOnly) {
      const warn = document.createElement("li");
      warn.className = "untap-summary-warn";
      warn.innerHTML = `<span>⚠ ${summary.deviceOnly} saved to THIS DEVICE ONLY — the shared library was unreachable. ` +
        `They won't work in multiplayer. Check your connection and import again.</span>`;
      list.appendChild(warn);
    }
  }
  showUntapStep("summary");
}

function initUntapImporter() {
  cacheUntapEls();
  untapEl.openUntapImport?.addEventListener("click", openUntapImport);
  untapEl.closeUntapImport?.addEventListener("click", () => untapEl.untapImportDialog?.close());
  untapEl.untapSummaryDone?.addEventListener("click", () => untapEl.untapImportDialog?.close());
  untapEl.untapFileInput?.addEventListener("change", event => handleUntapFile(event.target.files?.[0]));
  untapEl.untapBackToPick?.addEventListener("click", () => showUntapStep("pick"));
  untapEl.untapDoImport?.addEventListener("click", runUntapImport);
  untapEl.untapSelectAll?.addEventListener("click", () => setAllUntapIncluded(true));
  untapEl.untapSelectNone?.addEventListener("click", () => setAllUntapIncluded(false));
  untapEl.untapBatchCollection?.addEventListener("change", () => {
    const slug = untapEl.untapBatchCollection.value ? normalizeCollectionSlug(untapEl.untapBatchCollection.value) : "";
    untapReview.entries.forEach(entry => { entry.card.collection = slug; });
    // Clash detection is per-collection - re-evaluate the whole batch.
    refreshUntapDupFlags();
    renderUntapReview();
  });
  untapEl.untapReviewList?.addEventListener("input", handleUntapReviewEvent);
  untapEl.untapReviewList?.addEventListener("change", handleUntapReviewEvent);
  untapEl.untapReviewList?.addEventListener("click", handleUntapReviewClick);
}

loadSavedDeck();
bindEvents();
initializeCardCreation();
populateCollectionSelects();
initUntapImporter();
// Paint the current view + the "Loading cards…" state right away so the builder
// never shows an empty "0 cards" grid while the shared library downloads.
showView(state.activeView);
renderCardGrid();
// Load custom collections first so a card's collection slug resolves against the
// full list, then the pool. Falls straight through to loadCardPool if it fails.
loadCollections()
  .then(() => { populateCollectionSelects(); })
  .catch(() => {})
  .finally(() => { loadCardPool(); });
// If this page was opened as a multiplayer draft (?draft=1&room=…), take over
// and run the draft instead of the normal home screen. Safe no-op otherwise.
maybeStartMultiplayerDraft().catch(err => console.warn("Multiplayer draft init failed:", err));
window.addEventListener("resize", () => {
  if (state.activeView === "builder") queueDeckTableResize();
});
