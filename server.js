const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 3000;
const STARTING_BUDGET = 40;
const MAX_SKIPS = 3;
const MAX_SQUAD = 7;
const POOL_FOR_COUNT = { 2: 30, 3: 45, 4: 60 }; // 15 cards per player; each player takes up to 7
const ANILIST_URL = 'https://graphql.anilist.co';

const RANDOM_ANIME_TITLES = [
  'Bleach', 'Naruto', 'One Piece', 'Jujutsu Kaisen', 'Demon Slayer',
  'Attack on Titan', 'Hunter x Hunter', 'Dragon Ball Z', 'Death Note',
  'Fullmetal Alchemist: Brotherhood', 'Solo Leveling', 'Haikyuu!!',
  'My Hero Academia', 'Black Clover', 'Chainsaw Man', 'Vinland Saga', 'One Punch Man'
];

const BUILTIN_BLEACH_60 = [
  'Ichigo Kurosaki','Rukia Kuchiki','Sosuke Aizen','Byakuya Kuchiki','Kenpachi Zaraki',
  'Toshiro Hitsugaya','Kisuke Urahara','Yoruichi Shihoin','Ulquiorra Cifer','Grimmjow Jaegerjaquez',
  'Orihime Inoue','Uryu Ishida','Yasutora Sado','Renji Abarai','Shunsui Kyoraku',
  'Genryusai Shigekuni Yamamoto','Gin Ichimaru','Retsu Unohana','Mayuri Kurotsuchi','Jushiro Ukitake',
  'Shinji Hirako','Coyote Starrk','Baraggan Louisenbairn','Tier Harribel','Nelliel Tu Odelschwanck',
  'Yhwach','Jugram Haschwalth','Askin Nakk Le Vaar','Bambietta Basterbine','Bazz-B',
  'Ichibe Hyosube','Isshin Kurosaki','Ryuken Ishida','Zangetsu','White Ichigo',
  'Kon','Rangiku Matsumoto','Ikkaku Madarame','Yumichika Ayasegawa','Shuhei Hisagi',
  'Izuru Kira','Sajin Komamura','Soi Fon','Nemu Kurotsuchi','Yachiru Kusajishi',
  'Nnoitra Gilga','Szayelaporro Granz','Zommari Rureaux','Aaroniero Arruruerie','Yammy Llargo',
  'Tosen Kaname','Hiyori Sarugaki','Lisa Yadomaru','Kensei Muguruma','Rose Otoribashi',
  'Love Aikawa','Hachigen Ushoda','Mashiro Kuna','Kugo Ginjo','Shukuro Tsukishima'
];

const fs = require('fs');
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => {
  const pubIndex = path.join(__dirname, 'public', 'index.html');
  const rootIndex = path.join(__dirname, 'index.html');
  if (fs.existsSync(pubIndex)) return res.sendFile(pubIndex);
  if (fs.existsSync(rootIndex)) return res.sendFile(rootIndex);
  return res.status(404).send('Missing public/index.html');
});

// In-memory state (single source of truth)
const rooms = new Map();
const randomQueue = { 2: [], 3: [], 4: [] };

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  } while (rooms.has(code));
  return code;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Anime-accurate lore power map (out of 100)
const CANON_POWER = {
  // Bleach
  'ichigo kurosaki': 97,
  'sosuke aizen': 95,
  'yhwach': 99,
  'ichibe hyosube': 96,
  'genryusai shigekuni yamamoto': 94,
  'kenpachi zaraki': 90,
  'shunsui kyoraku': 86,
  'jugram haschwalth': 88,
  'kisuke urahara': 84,
  'retsu unohana': 82,
  'byakuya kuchiki': 76,
  'toshiro hitsugaya': 74,
  'uryu ishida': 78,
  'ulquiorra cifer': 72,
  'coyote starrk': 70,
  'baraggan luisenbairn': 68,
  'barragan louisenbairn': 68,
  'gin ichimaru': 66,
  'yoruichi shihoin': 65,
  'mayuri kurutsuchi': 64,
  'mayuri kurotsuchi': 64,
  'jushiro ukitake': 62,
  'askin nakk le vaar': 80,
  'bambietta basterbine': 52,
  'bazz-b': 58,
  'shinji hirako': 56,
  'tier harribel': 54,
  'nelliel tu odelschwanck': 50,
  'grimmjow jaegerjaquez': 48,
  'isshin kurosaki': 60,
  'zangetsu': 89,
  'white ichigo': 87,
  'nnoitra gilga': 42,
  'tosen kaname': 44,
  'soi fon': 40,
  'rukia kuchiki': 32,
  'sajin komamura': 30,
  'orihime inoue': 28,
  'ikkaku madarame': 22,
  'shuhei hisagi': 20,
  'rangiku matsumoto': 18,
  'yasutora sado': 15,
  'izuru kira': 14,
  'yumichika ayasegawa': 12,
  'renji abarai': 10,
  'nemu kurotsuchi': 12,
  'yachiru kusajishi': 16,
  'ryuken ishida': 46,
  'kugo ginjo': 45,
  'shukuro tsukishima': 38,
  'hiyori sarugaki': 14,
  'lisa yadomaru': 16,
  'kensei muguruma': 24,
  'rose otoribashi': 22,
  'love aikawa': 20,
  'hachigen ushoda': 26,
  'mashiro kuna': 14,
  'szayelaporro granz': 34,
  'zommari rureaux': 24,
  'aaroniero arruruerie': 12,
  'yammy llargo': 36,
  'kon': 1,
  // Naruto
  'naruto uzumaki': 97,
  'sasuke uchiha': 95,
  'kaguya otsutsuki': 99,
  'madara uchiha': 96,
  'hashirama senju': 94,
  'obito uchiha': 89,
  'minato namikaze': 86,
  'nagato': 85,
  'pain': 84,
  'itachi uchiha': 82,
  'might guy': 80,
  'kakashi hatake': 68,
  'gaara': 62,
  'orochimaru': 66,
  'jiraiya': 64,
  'tsunade': 58,
  'killer b': 65,
  'sakura haruno': 38,
  'rock lee': 35,
  'neji hyuga': 30,
  'shikamaru nara': 26,
  'hinata hyuga': 20,
  'tenten': 8,
  // One Piece
  'gol d. roger': 99,
  'edward newgate': 98,
  'kaido': 97,
  'shanks': 96,
  'monkey d. luffy': 95,
  'charlotte linlin': 93,
  'sakazuki': 91,
  'dracule mihawk': 92,
  'marshall d. teach': 90,
  'trafalgar law': 70,
  'eustass kid': 66,
  'roronoa zoro': 68,
  'sanji': 62,
  'jinbe': 52,
  'boa hancock': 58,
  'sabo': 72,
  'portgas d. ace': 60,
  'nico robin': 28,
  'franky': 26,
  'brook': 24,
  'nami': 14,
  'tony tony chopper': 12,
  'usopp': 8,
  'buggy': 5,
  // Dragon Ball
  'whis': 100,
  'beerus': 98,
  'son goku': 97,
  'goku': 97,
  'broly': 96,
  'vegeta': 95,
  'frieza': 92,
  'son gohan': 91,
  'gohan': 91,
  'piccolo': 72,
  'future trunks': 78,
  'android 17': 68,
  'android 18': 62,
  'krillin': 22,
  'tien shinhan': 18,
  'yamcha': 6,
  'mr. satan': 2,
  // Jujutsu Kaisen
  'ryomen sukuna': 99,
  'satoru gojo': 98,
  'yuta okkotsu': 86,
  'kenjaku': 84,
  'toji fushiguro': 76,
  'maki zenin': 74,
  'yuji itadori': 70,
  'suguru geto': 72,
  'mahito': 64,
  'jogo': 66,
  'megumi fushiguro': 52,
  'aoi todo': 44,
  'kento nanami': 34,
  'nobara kugisaki': 18,
  'kasumi miwa': 5,
  // Attack on Titan
  'eren yeager': 94,
  'levi ackerman': 88,
  'mikasa ackerman': 76,
  'zeke yeager': 72,
  'annie leonhart': 66,
  'reiner braun': 64,
  'armin arlert': 58,
  'erwin smith': 52,
  'hange zoe': 40,
  'jean kirstein': 28,
  'sasha braus': 20,
  'connie springer': 18,
  // Demon Slayer
  'yoriichi tsugikuni': 100,
  'muzan kibutsuji': 96,
  'kokushibo': 93,
  'douma': 85,
  'tanjiro kamado': 84,
  'akaza': 82,
  'gyomei himejima': 80,
  'sanemi shinazugawa': 72,
  'giyuu tomioka': 70,
  'kyojuro rengoku': 68,
  'tengen uzui': 64,
  'muichiro tokito': 74,
  'nezuko kamado': 55,
  'zenitsu agatsuma': 44,
  'inosuke hashibira': 42,
  'murata': 8,
  // Hunter x Hunter
  'meruem': 99,
  'isaac netero': 92,
  'chrollo lucilfer': 80,
  'hisoka morow': 76,
  'killua zoldyck': 68,
  'kurapika': 66,
  'gon freecss': 58,
  'leorio paradinight': 12,
  // One Punch Man
  'saitama': 100,
  'blast': 96,
  'garou': 95,
  'boros': 94,
  'tatsumaki': 90,
  'bang': 74,
  'genos': 58,
  'speed-o-sound sonic': 42,
  'mumen rider': 3,
  'king': 1,
  // Chainsaw Man
  'makima': 96,
  'denji': 72,
  'kishibe': 58,
  'power': 45,
  'aki hayakawa': 34,
  'kobeni higashiyama': 12,
  // Solo Leveling
  'sung jin-woo': 99,
  'ashborn': 98,
  'antares': 96,
  'beru': 82,
  'thomas andre': 78,
  'igris': 76,
  'cha hae-in': 56
};

function lookupCanonPower(rawName) {
  const n = (rawName || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!n) return null;
  if (CANON_POWER[n] != null) return CANON_POWER[n];
  for (const [key, val] of Object.entries(CANON_POWER)) {
    if (key.length >= 6 && (n.includes(key) || key.includes(n))) return val;
  }
  return null;
}

function computePower(rankIdx, total, role, favs, name, ctx = {}) {
  const maxFavs = Math.max(100, ctx.maxFavs || 45000);
  const animeScore = Math.max(40, Math.min(100, ctx.animeScore || 79));

  // 1) Lore / Canon strength (75% weight)
  const canon = lookupCanonPower(name);
  let lore;
  if (canon != null) {
    lore = canon;
  } else {
    const ratio = 1 - rankIdx / Math.max(1, total - 1);
    lore = Math.round(5 + Math.pow(ratio, 1.85) * 85);
    if (role === 'MAIN') lore += 8;
    const jitter = ((rankIdx * 7 + (favs || 13)) % 5) - 2;
    lore = Math.max(1, Math.min(99, lore + jitter));
  }

  // 2) Popularity from AniList favourites, steep log-scale inside cast (15% weight)
  const logRatio = Math.log10((favs || 0) + 1) / Math.log10(maxFavs + 1);
  const pop = Math.max(1, Math.min(100, Math.round(Math.pow(Math.max(0, Math.min(1, logRatio)), 3.2) * 100)));

  // 3) Review rating from AniList averageScore (major villains/canon elites aren't penalized for SUPPORTING tag)
  const isMajor = role === 'MAIN' || lore >= 70;
  const review = Math.max(1, Math.min(100, Math.round(
    isMajor ? animeScore + 10 : animeScore * 0.55
  )));

  // Lore-Heavy blend: 75% Lore + 15% Popularity + 10% Review
  const power = Math.max(1, Math.min(100, Math.round(0.75 * lore + 0.15 * pop + 0.10 * review)));
  const tier = power >= 85 ? 'S' : power >= 60 ? 'A' : power >= 30 ? 'B' : 'C';
  return { power, tier, breakdown: { lore, pop, review } };
}

function isJunkCharacter(raw) {
  const n = (raw || '').toLowerCase().trim();
  if (!n) return true;
  if (/\bnarrator\b|\bnarration\b|\bannouncer\b|\bcommentator\b|\bcommentary\b/.test(n)) return true;
  if (/\b(background|extra|unknown|unnamed|crowd|mob|bystander|passerby)\b/.test(n)) return true;
  if (/^(man|woman|boy|girl|old man|old woman|child|kid|student|teacher|soldier|guard|villager|citizen|reporter|police|officer|doctor|nurse|referee|host|operator|driver|clerk|waiter|waitress|thug|bandit|pirate|ninja|shinobi|hollow)(\s+[a-z0-9#]+)?$/.test(n)) return true;
  return false;
}

function fallbackBleachRoster() {
  return BUILTIN_BLEACH_60.map((name, i) => {
    const role = i < 12 ? 'MAIN' : 'SUPPORTING';
    const favourites = Math.max(50, Math.round(45000 * Math.pow(0.92, i)));
    return { name, image: '', role, favourites, ...computePower(i, 60, role, favourites, name, { maxFavs: 45000, animeScore: 79 }) };
  });
}

async function fetchAniList(query, variables) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getAnimeCast({ search, mediaId, needed = 60 }) {
  try {
    const gql = mediaId
      ? `query ($id: Int) { Media(id: $id, type: ANIME) { title { english romaji } averageScore meanScore c1: characters(page:1,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} c2: characters(page:2,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} c3: characters(page:3,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} c4: characters(page:4,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} } }`
      : `query ($search: String) { Media(search: $search, type: ANIME, sort: POPULARITY_DESC) { title { english romaji } averageScore meanScore c1: characters(page:1,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} c2: characters(page:2,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} c3: characters(page:3,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} c4: characters(page:4,perPage:25,sort:[FAVOURITES_DESC,ROLE]){edges{role node{name{full} image{large medium} favourites}}} } }`;
    const json = await fetchAniList(gql, mediaId ? { id: Number(mediaId) } : { search });
    const media = json?.data?.Media;
    if (!media) throw new Error('Anime not found');

    const title = media.title?.english || media.title?.romaji || search || 'Anime';
    const edges = [
      ...(media.c1?.edges || []),
      ...(media.c2?.edges || []),
      ...(media.c3?.edges || []),
      ...(media.c4?.edges || [])
    ];
    const seen = new Set();
    const chars = [];
    for (const e of edges) {
      const name = (e?.node?.name?.full || '').trim();
      if (!name || isJunkCharacter(name) || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      chars.push({
        name,
        image: e?.node?.image?.large || e?.node?.image?.medium || '',
        role: e?.role || 'SUPPORTING',
        favourites: e?.node?.favourites || 0
      });
      if (chars.length >= 60) break;
    }
    while (chars.length < needed) {
      chars.push({ name: `${title} Extra #${chars.length + 1}`, image: '', role: 'SUPPORTING', favourites: 10 });
    }
    const maxFavs = chars.reduce((m, c) => Math.max(m, c.favourites || 0), 100);
    const animeScore = media.averageScore || media.meanScore || 79;
    const roster = chars.map((c, i) => ({ ...c, ...computePower(i, chars.length, c.role, c.favourites, c.name, { maxFavs, animeScore }) }));
    return { title, roster, source: 'anilist' };
  } catch {
    return { title: 'Bleach', roster: fallbackBleachRoster(), source: 'fallback' };
  }
}

// REST endpoint for live search autocomplete
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ results: [] });
  try {
    const gql = `query ($search: String) { Page(page:1, perPage:7) { media(search:$search, type:ANIME, sort:POPULARITY_DESC) { id title{english romaji} coverImage{medium} seasonYear episodes format } } }`;
    const json = await fetchAniList(gql, { search: q });
    const results = (json?.data?.Page?.media || []).map(m => ({
      id: m.id,
      title: m.title?.english || m.title?.romaji || 'Unknown',
      image: m.coverImage?.medium || '',
      year: m.seasonYear || null,
      episodes: m.episodes || null,
      format: m.format || ''
    }));
    res.json({ results });
  } catch {
    res.json({ results: [] });
  }
});

// Room helpers
function publicRoom(room) {
  return {
    code: room.code,
    view: room.view,
    playerCount: room.playerCount,
    showPowerInAuction: room.showPowerInAuction,
    maxSquad: MAX_SQUAD,
    animeTitle: room.animeTitle,
    animeSource: room.animeSource,
    rosterCount: room.roster.length,
    players: room.players.map((p, i) => ({
      seat: i,
      name: p.name,
      isBot: p.isBot,
      isEmpty: p.isEmpty,
      budget: p.budget,
      skipsLeft: p.skipsLeft,
      squad: p.squad,
      connected: p.connected
    })),
    board: room.view === 'lobby' ? [] : room.board.map(t => ({
      num: t.num,
      status: t.status,
      ownerIdx: t.ownerIdx,
      price: t.price,
      char: t.status === 'hidden' ? null : t.char
    })),
    turnIdx: room.turnIdx,
    phase: room.phase,
    activeTileNum: room.activeTileNum,
    currentBid: room.currentBid,
    highBidderIdx: room.highBidderIdx,
    biddingTurnIdx: room.biddingTurnIdx,
    isRandomMatch: room.isRandomMatch,
    lastEvent: room.lastEvent || null
  };
}

function emitEvent(room, type, extra = {}) {
  room.eventSeq = (room.eventSeq || 0) + 1;
  room.lastEvent = { seq: room.eventSeq, type, ...extra };
}

function broadcast(room) {
  io.to(room.code).emit('room_state', publicRoom(room));
}

function nextEligibleBidder(room, fromIdx, excludeSet) {
  const n = room.players.length;
  for (let step = 1; step <= n; step++) {
    const idx = (fromIdx + step) % n;
    const p = room.players[idx];
    if (!p || excludeSet.has(idx) || room.highBidderIdx === idx || p.squad.length >= MAX_SQUAD || p.budget < room.currentBid + 1) continue;
    return idx;
  }
  return null;
}

function getActiveTile(room) {
  return room.activeTileNum == null ? null : room.board.find(t => t.num === room.activeTileNum) || null;
}

function finalizeSale(room, winnerIdx, price) {
  const tile = getActiveTile(room);
  if (!tile) return;
  const winner = room.players[winnerIdx];
  winner.budget -= price;
  winner.squad.push({ ...tile.char, num: tile.num, price });
  tile.status = 'sold';
  tile.ownerIdx = winnerIdx;
  tile.price = price;
  emitEvent(room, 'sold', {
    charName: tile.char.name,
    power: tile.char.power,
    tier: tile.char.tier,
    winnerName: winner.name,
    winnerIdx,
    price,
    tileNum: tile.num
  });
  advanceTurn(room);
}

function resolveNoTakers(room) {
  const tile = getActiveTile(room);
  if (!tile) return;
  const pickerIdx = room.turnIdx;
  const picker = room.players[pickerIdx];
  if (picker.skipsLeft > 0) {
    picker.skipsLeft -= 1;
    tile.status = 'skipped';
    emitEvent(room, 'skipped', { charName: tile.char.name, tileNum: tile.num, reason: 'skip' });
    advanceTurn(room);
  } else if (picker.budget >= 1 && picker.squad.length < MAX_SQUAD) {
    finalizeSale(room, pickerIdx, 1);
  } else {
    tile.status = 'skipped';
    emitEvent(room, 'skipped', { charName: tile.char.name, tileNum: tile.num, reason: 'unclaimed' });
    advanceTurn(room);
  }
}

function advanceTurn(room) {
  room.activeTileNum = null;
  room.currentBid = 0;
  room.highBidderIdx = null;
  room.biddingTurnIdx = null;
  room.passedPlayers = [];
  const hiddenLeft = room.board.filter(t => t.status === 'hidden').length;
  const anyoneCanPlay = room.players.some(p => p.budget >= 1 && p.squad.length < MAX_SQUAD);
  if (hiddenLeft === 0 || !anyoneCanPlay) {
    room.view = 'results';
    room.phase = 'done';
    emitEvent(room, 'finished');
    broadcast(room);
    return;
  }
  let nextTurn = (room.turnIdx + 1) % room.players.length;
  for (let step = 0; step < room.players.length; step++) {
    const candidate = (room.turnIdx + 1 + step) % room.players.length;
    if (room.players[candidate].squad.length < MAX_SQUAD && room.players[candidate].budget >= 1) {
      nextTurn = candidate;
      break;
    }
  }
  room.turnIdx = nextTurn;
  room.phase = 'pick';
  broadcast(room);
  scheduleBot(room);
}

function startAuctionNow(room) {
  const poolSize = POOL_FOR_COUNT[room.playerCount];
  const pool = room.roster.slice(0, poolSize);
  room.players.forEach(p => {
    p.budget = STARTING_BUDGET;
    p.skipsLeft = MAX_SKIPS;
    p.squad = [];
  });
  room.board = shuffle(pool).map((ch, i) => ({
    num: i + 1,
    char: ch,
    status: 'hidden',
    ownerIdx: null,
    price: 0
  }));
  room.turnIdx = 0;
  room.phase = 'pick';
  room.activeTileNum = null;
  room.currentBid = 0;
  room.highBidderIdx = null;
  room.biddingTurnIdx = null;
  room.passedPlayers = [];
  room.view = 'game';
  emitEvent(room, 'start');
  // Remove from random queue if it was waiting
  const q = randomQueue[room.playerCount];
  if (q) randomQueue[room.playerCount] = q.filter(c => c !== room.code);
  broadcast(room);
  scheduleBot(room);
}

function scheduleBot(room) {
  if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
  if (room.view !== 'game') return;
  const actorIdx = (room.phase === 'pick' || room.phase === 'picker_decision') ? room.turnIdx : room.biddingTurnIdx;
  const actor = room.players[actorIdx];
  if (!actor || !actor.isBot) return;

  room.botTimer = setTimeout(() => {
    if (room.phase === 'pick') {
      const hidden = room.board.filter(t => t.status === 'hidden');
      if (hidden.length > 0) handlePick(room, actorIdx, hidden[Math.floor(Math.random() * hidden.length)].num);
      return;
    }
    const tile = getActiveTile(room);
    if (!tile) return;
    const pwr = tile.char.power;
    const left = room.board.filter(t => t.status === 'hidden').length + 1;
    const perPlayer = Math.max(1, left / room.players.length);
    const mult = pwr >= 88 ? 3.0 : pwr >= 65 ? 2.0 : pwr >= 35 ? 1.2 : 0.45;
    const maxBid = Math.min(actor.budget, Math.max(1, Math.round((actor.budget / perPlayer) * mult)));

    if (room.phase === 'picker_decision') {
      if (actor.squad.length < MAX_SQUAD && actor.budget >= 1 && (pwr >= 55 || actor.skipsLeft === 0 || Math.random() < 0.25)) handlePickerBid(room, actorIdx, 1);
      else handlePickerSkip(room, actorIdx);
    } else if (room.phase === 'takeover') {
      if (actor.squad.length < MAX_SQUAD && actor.budget >= 1 && (pwr >= 60 || (pwr >= 35 && Math.random() < 0.35))) handleTakeoverBid(room, actorIdx, 1);
      else handleTakeoverPass(room, actorIdx);
    } else if (room.phase === 'bidding') {
      if (actor.squad.length < MAX_SQUAD && room.currentBid + 1 <= maxBid && Math.random() < 0.78) handleRaise(room, actorIdx, 1);
      else handlePassBid(room, actorIdx);
    }
  }, 650);
}

function handlePick(room, seat, num) {
  if (room.view !== 'game' || room.phase !== 'pick' || room.turnIdx !== seat) return;
  const tile = room.board.find(t => t.num === num && t.status === 'hidden');
  if (!tile) return;
  tile.status = 'active';
  room.activeTileNum = num;
  room.currentBid = 0;
  room.highBidderIdx = null;
  room.biddingTurnIdx = null;
  room.passedPlayers = [];
  room.phase = 'picker_decision';
  emitEvent(room, 'reveal', { charName: tile.char.name, power: tile.char.power, tier: tile.char.tier, tileNum: num });
  broadcast(room);
  scheduleBot(room);
}

function handlePickerBid(room, seat, amt) {
  if (room.phase !== 'picker_decision' || room.turnIdx !== seat) return;
  const p = room.players[seat];
  if (!p || p.budget < amt || p.squad.length >= MAX_SQUAD) return;
  room.currentBid = amt;
  room.highBidderIdx = seat;
  room.passedPlayers = [];
  room.phase = 'bidding';
  const next = nextEligibleBidder(room, seat, new Set());
  if (next === null) return finalizeSale(room, seat, amt);
  room.biddingTurnIdx = next;
  emitEvent(room, 'bid', { amount: amt, bidderName: p.name, tileNum: room.activeTileNum });
  broadcast(room);
  scheduleBot(room);
}

function handlePickerSkip(room, seat) {
  if (room.phase !== 'picker_decision' || room.turnIdx !== seat) return;
  room.passedPlayers = [seat];
  room.currentBid = 0;
  room.highBidderIdx = null;
  const next = nextEligibleBidder(room, seat, new Set([seat]));
  if (next === null) return resolveNoTakers(room);
  room.phase = 'takeover';
  room.biddingTurnIdx = next;
  emitEvent(room, 'pass', { actorName: room.players[seat].name });
  broadcast(room);
  scheduleBot(room);
}

function handleTakeoverBid(room, seat, amt) {
  if (room.phase !== 'takeover' || room.biddingTurnIdx !== seat) return;
  const p = room.players[seat];
  if (!p || p.budget < amt || p.squad.length >= MAX_SQUAD) return;
  room.currentBid = amt;
  room.highBidderIdx = seat;
  room.phase = 'bidding';
  const next = nextEligibleBidder(room, seat, new Set(room.passedPlayers));
  if (next === null) return finalizeSale(room, seat, amt);
  room.biddingTurnIdx = next;
  emitEvent(room, 'bid', { amount: amt, bidderName: p.name, tileNum: room.activeTileNum });
  broadcast(room);
  scheduleBot(room);
}

function handleTakeoverPass(room, seat) {
  if (room.phase !== 'takeover' || room.biddingTurnIdx !== seat) return;
  if (!room.passedPlayers.includes(seat)) room.passedPlayers.push(seat);
  const next = nextEligibleBidder(room, seat, new Set(room.passedPlayers));
  if (next === null) return resolveNoTakers(room);
  room.biddingTurnIdx = next;
  emitEvent(room, 'pass', { actorName: room.players[seat].name });
  broadcast(room);
  scheduleBot(room);
}

function handleRaise(room, seat, inc) {
  if (room.phase !== 'bidding' || room.biddingTurnIdx !== seat) return;
  const p = room.players[seat];
  const nextBid = room.currentBid + inc;
  if (!p || p.budget < nextBid || p.squad.length >= MAX_SQUAD) return;
  room.currentBid = nextBid;
  room.highBidderIdx = seat;
  const next = nextEligibleBidder(room, seat, new Set(room.passedPlayers));
  if (next === null) return finalizeSale(room, seat, nextBid);
  room.biddingTurnIdx = next;
  emitEvent(room, 'bid', { amount: nextBid, bidderName: p.name, tileNum: room.activeTileNum });
  broadcast(room);
  scheduleBot(room);
}

function handlePassBid(room, seat) {
  if (room.phase !== 'bidding' || room.biddingTurnIdx !== seat) return;
  if (!room.passedPlayers.includes(seat)) room.passedPlayers.push(seat);
  const next = nextEligibleBidder(room, seat, new Set(room.passedPlayers));
  if (next === null) return finalizeSale(room, room.highBidderIdx, room.currentBid);
  room.biddingTurnIdx = next;
  emitEvent(room, 'pass', { actorName: room.players[seat].name });
  broadcast(room);
  scheduleBot(room);
}

function createRoomObject({ playerCount, hostName, hostClientId, socketId, isRandomMatch = false }) {
  const code = makeCode();
  const count = [2, 3, 4].includes(Number(playerCount)) ? Number(playerCount) : 2;
  const players = [];
  for (let i = 0; i < count; i++) {
    players.push({
      seat: i,
      name: i === 0 ? (hostName || 'Player 1').slice(0, 16) : '',
      clientId: i === 0 ? hostClientId : null,
      socketId: i === 0 ? socketId : null,
      isBot: false,
      isEmpty: i !== 0,
      connected: i === 0,
      budget: STARTING_BUDGET,
      skipsLeft: MAX_SKIPS,
      squad: []
    });
  }
  const room = {
    code,
    view: 'lobby',
    playerCount: count,
    showPowerInAuction: true,
    animeTitle: 'Bleach',
    animeSource: 'fallback',
    roster: fallbackBleachRoster(),
    players,
    board: [],
    turnIdx: 0,
    phase: 'pick',
    activeTileNum: null,
    currentBid: 0,
    highBidderIdx: null,
    biddingTurnIdx: null,
    passedPlayers: [],
    isRandomMatch,
    botTimer: null,
    createdAt: Date.now()
  };
  rooms.set(code, room);
  return room;
}

// Cleanup stale rooms every 30 min
setInterval(() => {
  const cutoff = Date.now() - 3 * 60 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    if (room.createdAt < cutoff && !room.players.some(p => p.connected)) {
      if (room.botTimer) clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}, 30 * 60 * 1000);

io.on('connection', (socket) => {
  let currentCode = null;
  let currentSeat = null;

  function leaveCurrent() {
    if (!currentCode) return;
    const room = rooms.get(currentCode);
    socket.leave(currentCode);
    if (room && currentSeat != null && room.players[currentSeat]) {
      room.players[currentSeat].connected = false;
      room.players[currentSeat].socketId = null;
      broadcast(room);
    }
    currentCode = null;
    currentSeat = null;
  }

  socket.on('create_room', async ({ name, playerCount, clientId }) => {
    leaveCurrent();
    const room = createRoomObject({ playerCount, hostName: name, hostClientId: clientId, socketId: socket.id });
    currentCode = room.code;
    currentSeat = 0;
    socket.join(room.code);
    socket.emit('joined', { seat: 0, room: publicRoom(room) });
    const data = await getAnimeCast({ search: 'Bleach', needed: POOL_FOR_COUNT[room.playerCount] });
    room.animeTitle = data.title;
    room.roster = data.roster;
    room.animeSource = data.source;
    broadcast(room);
  });

  socket.on('join_room', ({ code, name, clientId }) => {
    const clean = String(code || '').trim().toUpperCase();
    const room = rooms.get(clean);
    if (!room) return socket.emit('err', 'Room not found.');

    leaveCurrent();
    let seat = room.players.findIndex(p => p.clientId && p.clientId === clientId);
    if (seat === -1) {
      seat = room.players.findIndex(p => p.isEmpty || !p.name);
      if (seat === -1) return socket.emit('err', 'Room is full.');
      room.players[seat].name = (name || `Player ${seat + 1}`).slice(0, 16);
      room.players[seat].clientId = clientId;
      room.players[seat].isBot = false;
      room.players[seat].isEmpty = false;
    }
    room.players[seat].connected = true;
    room.players[seat].socketId = socket.id;
    currentCode = room.code;
    currentSeat = seat;
    socket.join(room.code);
    socket.emit('joined', { seat, room: publicRoom(room) });
    broadcast(room);
  });

  socket.on('find_random_match', async ({ name, playerCount, clientId }) => {
    const count = [2, 3, 4].includes(Number(playerCount)) ? Number(playerCount) : 2;
    leaveCurrent();

    // Look for an open human waiting room of the same size
    const queue = randomQueue[count] || [];
    while (queue.length > 0) {
      const code = queue[0];
      const room = rooms.get(code);
      if (!room || room.view !== 'lobby') {
        queue.shift();
        continue;
      }
      const seat = room.players.findIndex(p => p.isEmpty || !p.name);
      if (seat === -1) {
        queue.shift();
        continue;
      }
      room.players[seat].name = (name || `Player ${seat + 1}`).slice(0, 16);
      room.players[seat].clientId = clientId;
      room.players[seat].isBot = false;
      room.players[seat].isEmpty = false;
      room.players[seat].connected = true;
      room.players[seat].socketId = socket.id;
      currentCode = room.code;
      currentSeat = seat;
      socket.join(room.code);
      socket.emit('joined', { seat, room: publicRoom(room) });

      // Auto-start when room fills with real humans!
      if (!room.players.some(p => p.isEmpty || !p.name)) {
        queue.shift();
        startAuctionNow(room);
      } else {
        broadcast(room);
      }
      return;
    }

    // No waiting humans — host a new queue room with a surprise anime!
    const room = createRoomObject({ playerCount: count, hostName: name, hostClientId: clientId, socketId: socket.id, isRandomMatch: true });
    randomQueue[count].push(room.code);
    currentCode = room.code;
    currentSeat = 0;
    socket.join(room.code);
    socket.emit('joined', { seat: 0, room: publicRoom(room) });
    const pickTitle = RANDOM_ANIME_TITLES[Math.floor(Math.random() * RANDOM_ANIME_TITLES.length)];
    const data = await getAnimeCast({ search: pickTitle, needed: POOL_FOR_COUNT[count] });
    room.animeTitle = data.title;
    room.roster = data.roster;
    room.animeSource = data.source;
    broadcast(room);
  });

  socket.on('set_anime', async ({ search, mediaId }) => {
    const room = rooms.get(currentCode);
    if (!room || currentSeat !== 0 || room.view !== 'lobby') return;
    const data = await getAnimeCast({ search, mediaId, needed: POOL_FOR_COUNT[room.playerCount] });
    room.animeTitle = data.title;
    room.roster = data.roster;
    room.animeSource = data.source;
    broadcast(room);
  });

  socket.on('toggle_power', ({ show }) => {
    const room = rooms.get(currentCode);
    if (!room || currentSeat !== 0 || room.view !== 'lobby') return;
    room.showPowerInAuction = Boolean(show);
    broadcast(room);
  });

  socket.on('fill_bots', () => {
    const room = rooms.get(currentCode);
    if (!room || currentSeat !== 0 || room.view !== 'lobby') return;
    room.players.forEach((p, i) => {
      if (p.isEmpty || !p.name) {
        p.name = `Bot ${i + 1}`;
        p.isBot = true;
        p.isEmpty = false;
        p.connected = true;
      }
    });
    broadcast(room);
  });

  socket.on('start_auction', () => {
    const room = rooms.get(currentCode);
    if (!room || currentSeat !== 0 || room.view !== 'lobby') return;
    if (room.players.some(p => p.isEmpty || !p.name)) return socket.emit('err', 'Fill all seats first.');
    startAuctionNow(room);
  });

  socket.on('pick_tile', ({ num }) => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handlePick(room, currentSeat, Number(num));
  });
  socket.on('picker_bid', ({ amount }) => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handlePickerBid(room, currentSeat, Number(amount) || 1);
  });
  socket.on('picker_skip', () => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handlePickerSkip(room, currentSeat);
  });
  socket.on('takeover_bid', ({ amount }) => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handleTakeoverBid(room, currentSeat, Number(amount) || 1);
  });
  socket.on('takeover_pass', () => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handleTakeoverPass(room, currentSeat);
  });
  socket.on('raise_bid', ({ amount }) => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handleRaise(room, currentSeat, Number(amount) || 1);
  });
  socket.on('pass_bid', () => {
    const room = rooms.get(currentCode);
    if (room && currentSeat != null) handlePassBid(room, currentSeat);
  });
  socket.on('finish_early', () => {
    const room = rooms.get(currentCode);
    if (!room || currentSeat !== 0 || room.view !== 'game') return;
    room.view = 'results';
    room.phase = 'done';
    broadcast(room);
  });
  socket.on('play_again', () => {
    const room = rooms.get(currentCode);
    if (!room || currentSeat !== 0) return;
    room.view = 'lobby';
    room.board = [];
    broadcast(room);
  });
  socket.on('leave_room', leaveCurrent);
  socket.on('disconnect', leaveCurrent);
});

server.listen(PORT, () => {
  console.log(`Anime Auction v2 running on http://localhost:${PORT}`);
});
