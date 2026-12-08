/**
 * Shared classroom box for 孝心承諾卡.
 * Students POST cards to a short class code; the teacher polls and views them.
 */

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LEN = 6;
const DEFAULT_CODE = "XIAOXIN";
const RESERVED_CODES = new Set([DEFAULT_CODE]);
const ROOM_TTL = 60 * 24 * 60 * 60; // 60 days
const MAX_BODY = 8 * 1024;
const MAX_CARDS = 200;
const MAX_IMPORT = 80;
const ALLOWED_ORIGINS = new Set(["https://nhto.github.io"]);

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const parts = path.split("/").filter(Boolean);

      if (request.method === "GET" && (path === "/" || path === "/health")) {
        return json({ ok: true, service: "xiaoxin-promise-cards" }, 200, cors);
      }

      if (request.method === "POST" && path === "/rooms") {
        return await createRoom(request, env, cors);
      }

      if (parts[0] === "rooms" && parts[1] && !parts[2]) {
        if (request.method === "GET") {
          return await getRoom(request, env, parts[1], cors);
        }
      }

      if (parts[0] === "rooms" && parts[1] && parts[2] === "cards" && parts[3] === "delete" && !parts[4]) {
        if (request.method === "POST") {
          return await deleteCard(request, env, parts[1], cors);
        }
      }

      if (parts[0] === "rooms" && parts[1] && parts[2] === "cards" && parts[3] === "delete-many" && !parts[4]) {
        if (request.method === "POST") {
          return await deleteManyCards(request, env, parts[1], cors);
        }
      }

      if (parts[0] === "rooms" && parts[1] && parts[2] === "cards" && !parts[3]) {
        if (request.method === "POST") {
          return await postCard(request, env, parts[1], cors);
        }
      }

      if (parts[0] === "rooms" && parts[1] && parts[2] === "import" && !parts[3]) {
        if (request.method === "POST") {
          return await importCards(request, env, parts[1], cors);
        }
      }

      if (parts[0] === "rooms" && parts[1] && parts[2] === "claim" && !parts[3]) {
        if (request.method === "POST") {
          return await claimRoom(request, env, parts[1], cors);
        }
      }

      if (parts[0] === "rooms" && parts[1] && parts[2] === "clear" && !parts[3]) {
        if (request.method === "POST") {
          return await clearRoom(request, env, parts[1], cors);
        }
      }

      return json({ ok: false, error: "找不到這個網址。" }, 404, cors);
    } catch (err) {
      console.error("unhandled", err && err.message ? err.message : String(err));
      return json({ ok: false, error: "伺服器暫時未能處理，請稍後再試。" }, 500, cors);
    }
  },
};

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

function normalizeCode(raw) {
  const code = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");
  if (RESERVED_CODES.has(code)) return code;
  if (code.length !== CODE_LEN) return "";
  for (let i = 0; i < code.length; i++) {
    if (ALPHABET.indexOf(code[i]) === -1) return "";
  }
  return code;
}

function isReservedCode(code) {
  return RESERVED_CODES.has(code);
}

async function ensureRoom(env, code) {
  let room = await loadRoom(env, code);
  if (room) return room;
  if (!isReservedCode(code)) return null;
  room = {
    hostTokenHash: "",
    createdAt: Date.now(),
    cards: [],
    reserved: true,
  };
  await saveRoom(env, code, room);
  const again = await loadRoom(env, code);
  return again || room;
}

function roomKey(code) {
  return "room:" + code;
}

function randomCode() {
  const bytes = new Uint8Array(CODE_LEN);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function newCardId() {
  return randomToken().slice(0, 16);
}

function findCardIndex(cards, body) {
  if (!body || typeof body !== "object") return -1;
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (id) {
    for (let i = 0; i < cards.length; i++) {
      if (cards[i] && cards[i].id === id) return i;
    }
  }
  const name = body.name == null ? null : String(body.name);
  const ts = body.ts == null || body.ts === "" ? NaN : Number(body.ts);
  if (isFinite(ts)) {
    const matches = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (!c || Number(c.ts) !== ts) continue;
      if (name != null && String(c.name) !== name) continue;
      matches.push(i);
    }
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      const idx = Number(body.index);
      if (Number.isInteger(idx) && matches.indexOf(idx) !== -1) return idx;
    }
  }
  return -1;
}


async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqual(a, b) {
  const left = new TextEncoder().encode(String(a || ""));
  const right = new TextEncoder().encode(String(b || ""));
  const len = Math.max(left.length, right.length, 1);
  let diff = left.length ^ right.length;
  for (let i = 0; i < len; i++) {
    const x = i < left.length ? left[i] : 0;
    const y = i < right.length ? right[i] : 0;
    diff |= x ^ y;
  }
  return diff === 0;
}

async function rateLimit(env, key, limit, windowSec) {
  const bucket = Math.floor(Date.now() / 1000 / windowSec);
  const k = "rl:" + key + ":" + bucket;
  const current = parseInt((await env.CARDS.get(k)) || "0", 10);
  if (current >= limit) return false;
  await env.CARDS.put(k, String(current + 1), { expirationTtl: windowSec + 10 });
  return true;
}

async function readJson(request) {
  const lenHeader = request.headers.get("Content-Length");
  if (lenHeader && parseInt(lenHeader, 10) > MAX_BODY) {
    return { error: "內容太大，承諾卡不能包含圖片檔案。", status: 413 };
  }
  const text = await request.text();
  if (text.length > MAX_BODY) {
    return { error: "內容太大，承諾卡不能包含圖片檔案。", status: 413 };
  }
  if (!text) return { data: {} };
  try {
    return { data: JSON.parse(text) };
  } catch (err) {
    return { error: "資料格式不正確。", status: 400 };
  }
}

function readBearer(request, body) {
  const header = request.headers.get("Authorization") || "";
  const match = /^Bearer\s+(\S+)/i.exec(header);
  if (match) return match[1].trim();
  if (body && typeof body.hostToken === "string") return body.hostToken.trim();
  return "";
}

function validateCard(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "承諾卡資料不正確。" };
  }
  const name = String(raw.name == null ? "" : raw.name).trim();
  if (name.length > 40) return { error: "名字太長。" };

  let deeds = raw.deeds;
  if (deeds == null) deeds = [];
  if (!Array.isArray(deeds)) return { error: "「我會做到」的內容不正確。" };
  if (deeds.length > 20) return { error: "選了太多項目。" };
  const cleanDeeds = [];
  for (let i = 0; i < deeds.length; i++) {
    const item = String(deeds[i] == null ? "" : deeds[i]).trim();
    if (!item) continue;
    if (item.length > 40) return { error: "承諾項目太長。" };
    if (/^\s*data:/i.test(item)) return { error: "承諾卡不能上傳檔案內容。" };
    cleanDeeds.push(item);
  }

  const wish = String(raw.wish == null ? "" : raw.wish).trim();
  if (wish.length > 80) return { error: "小目標太長。" };

  const date = String(raw.date == null ? "" : raw.date).trim();
  if (date.length > 40) return { error: "日期太長。" };

  const illus = String(raw.illus == null ? "" : raw.illus).trim();
  if (illus) {
    if (/^scene:[a-z][a-z0-9-]{0,47}$/i.test(illus)) {
      // built-in scene key, e.g. scene:heart — keep as-is
    } else if (/^https?:\/\//i.test(illus) && !/^\s*data:/i.test(illus) && illus.toLowerCase().indexOf("data:") === -1) {
      if (illus.length > 2000) return { error: "圖片網址太長。" };
    } else if (/^\s*data:/i.test(illus)) {
      return { error: "插圖請使用課堂內的畫面，不能直接上傳圖片檔案。" };
    } else {
      return { error: "插圖必須是普通的網址，或課堂內的畫面編號。" };
    }
  }

  let gender = String(raw.gender == null ? "" : raw.gender).trim().toLowerCase();
  if (gender && gender !== "boy" && gender !== "girl") {
    return { error: "性別只能是男或女。" };
  }

  let ts = raw.ts;
  if (ts == null || ts === "") ts = Date.now();
  if (typeof ts !== "number" || !isFinite(ts)) {
    ts = parseInt(String(ts), 10);
  }
  if (!isFinite(ts) || ts < 0) ts = Date.now();

  return {
    card: {
      name: name || "（沒有寫名字）",
      deeds: cleanDeeds,
      wish,
      date,
      illus,
      gender,
      ts,
    },
  };
}

async function loadRoom(env, code) {
  const raw = await env.CARDS.get(roomKey(code));
  if (!raw) return null;
  try {
    const room = JSON.parse(raw);
    if (!room || typeof room !== "object") return null;
    if (!Array.isArray(room.cards)) room.cards = [];
    return room;
  } catch (err) {
    return null;
  }
}

async function saveRoom(env, code, room) {
  await env.CARDS.put(roomKey(code), JSON.stringify(room), { expirationTtl: ROOM_TTL });
}

async function requireHost(request, env, code, body, cors) {
  const room = await loadRoom(env, code);
  if (!room) {
    return { error: json({ ok: false, error: "找不到這個課堂編號。" }, 404, cors) };
  }
  const token = readBearer(request, body);
  if (!token) {
    return { error: json({ ok: false, error: "只有開班的老師可以做這個動作。" }, 401, cors) };
  }
  const hash = await sha256hex(token);
  if (!timingSafeEqual(hash, room.hostTokenHash || "")) {
    return { error: json({ ok: false, error: "只有開班的老師可以做這個動作。" }, 403, cors) };
  }
  return { room };
}

async function loadManagedRoom(request, env, code, body, cors) {
  // Delete / clear: any existing classroom can be managed from a teacher computer
  // without the original host token (same as the default class XIAOXIN).
  // Import still requires the host token via requireHost.
  if (isReservedCode(code)) {
    const room = await ensureRoom(env, code);
    if (!room) {
      return { error: json({ ok: false, error: "找不到這個課堂編號。" }, 404, cors) };
    }
    return { room };
  }
  const room = await loadRoom(env, code);
  if (!room) {
    return { error: json({ ok: false, error: "找不到這個課堂編號。" }, 404, cors) };
  }
  return { room };
}

async function createRoom(request, env, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "create:" + ip, 10, 3600))) {
    return json({ ok: false, error: "開班次數太多，請稍後再試。" }, 429, cors);
  }

  let code = "";
  for (let i = 0; i < 8; i++) {
    const candidate = randomCode();
    const existing = await env.CARDS.get(roomKey(candidate));
    if (!existing) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    return json({ ok: false, error: "暫時未能開班，請再試一次。" }, 500, cors);
  }

  const hostToken = randomToken();
  const hostTokenHash = await sha256hex(hostToken);
  const room = {
    hostTokenHash,
    createdAt: Date.now(),
    cards: [],
  };
  await saveRoom(env, code, room);
  return json({ ok: true, code, hostToken }, 201, cors);
}

async function getRoom(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "get:" + ip, 90, 60))) {
    return json({ ok: false, error: "查詢太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);
  const room = await ensureRoom(env, code);
  if (!room) return json({ ok: false, error: "找不到這個課堂編號。" }, 404, cors);
  return json({ ok: true, code, cards: room.cards, count: room.cards.length }, 200, cors);
}

async function postCard(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "post:" + ip, 20, 60))) {
    return json({ ok: false, error: "上傳太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);

  const parsed = await readJson(request);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status, cors);

  const checked = validateCard(parsed.data);
  if (checked.error) return json({ ok: false, error: checked.error }, 400, cors);

  const room = await ensureRoom(env, code);
  if (!room) return json({ ok: false, error: "找不到這個課堂編號，請再輸入一次，或請老師重新開班。" }, 404, cors);
  if (room.cards.length >= MAX_CARDS) {
    return json({ ok: false, error: "這一班已收滿承諾卡。" }, 400, cors);
  }

  checked.card.id = newCardId();
  room.cards.push(checked.card);
  await saveRoom(env, code, room);
  return json({ ok: true, count: room.cards.length }, 201, cors);
}

async function importCards(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "import:" + ip, 10, 3600))) {
    return json({ ok: false, error: "匯入太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);

  const parsed = await readJson(request);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status, cors);

  const host = await requireHost(request, env, code, parsed.data, cors);
  if (host.error) return host.error;

  let list = parsed.data;
  if (list && !Array.isArray(list) && Array.isArray(list.cards)) list = list.cards;
  if (!Array.isArray(list)) {
    return json({ ok: false, error: "這個檔案讀不出承諾卡資料。" }, 400, cors);
  }
  if (list.length > MAX_IMPORT) {
    return json({ ok: false, error: "一次匯入太多份了，請分批再試。" }, 400, cors);
  }

  const room = host.room;
  const added = [];
  for (let i = 0; i < list.length; i++) {
    if (room.cards.length + added.length >= MAX_CARDS) break;
    const checked = validateCard(list[i]);
    if (checked.card) {
      checked.card.id = newCardId();
      added.push(checked.card);
    }
  }
  if (!added.length) {
    return json({ ok: false, error: "這個檔案讀不出承諾卡資料。" }, 400, cors);
  }
  room.cards = room.cards.concat(added);
  await saveRoom(env, code, room);
  return json({ ok: true, imported: added.length, count: room.cards.length }, 200, cors);
}

async function claimRoom(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "claim:" + ip, 10, 3600))) {
    return json({ ok: false, error: "操作太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);
  if (!isReservedCode(code)) {
    return json({ ok: false, error: "只有預設課堂可以在老師電腦綁定。" }, 400, cors);
  }
  const room = await ensureRoom(env, code);
  if (!room) return json({ ok: false, error: "找不到這個課堂編號。" }, 404, cors);
  if (room.hostTokenHash) {
    return json({ ok: false, error: "這個預設課堂已經由另一台老師電腦綁定。你仍然可以查看作品，或按「新開一班」。", claimed: true }, 409, cors);
  }
  const hostToken = randomToken();
  room.hostTokenHash = await sha256hex(hostToken);
  room.reserved = true;
  await saveRoom(env, code, room);
  return json({ ok: true, code, hostToken }, 200, cors);
}

async function deleteCard(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "delete:" + ip, 30, 60))) {
    return json({ ok: false, error: "操作太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);

  const parsed = await readJson(request);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status, cors);

  const host = await loadManagedRoom(request, env, code, parsed.data, cors);
  if (host.error) return host.error;

  const index = findCardIndex(host.room.cards, parsed.data);
  if (index < 0) {
    return json({ ok: false, error: "找不到要刪除的承諾卡，可能已經被刪除了。" }, 404, cors);
  }
  host.room.cards.splice(index, 1);
  await saveRoom(env, code, host.room);
  return json({ ok: true, count: host.room.cards.length }, 200, cors);
}

async function deleteManyCards(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "delete:" + ip, 30, 60))) {
    return json({ ok: false, error: "操作太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);

  const parsed = await readJson(request);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status, cors);

  const list = parsed.data && Array.isArray(parsed.data.cards) ? parsed.data.cards : null;
  if (!list || !list.length) {
    return json({ ok: false, error: "請先選擇要刪除的承諾卡。" }, 400, cors);
  }
  if (list.length > MAX_CARDS) {
    return json({ ok: false, error: "一次選擇的承諾卡太多。" }, 400, cors);
  }

  const host = await loadManagedRoom(request, env, code, parsed.data, cors);
  if (host.error) return host.error;
  if (!Array.isArray(host.room.cards)) host.room.cards = [];

  // 先找出所有要刪除的位置，再一次過刪除（避免逐張刪除時位置改變）
  const targets = new Set();
  let missing = 0;
  for (const spec of list) {
    const index = findCardIndex(host.room.cards, spec);
    if (index < 0) {
      missing++;
      continue;
    }
    targets.add(index);
  }
  if (!targets.size) {
    return json({ ok: false, deleted: 0, missing, count: host.room.cards.length, error: "找不到要刪除的承諾卡，可能已經被刪除了。" }, 404, cors);
  }
  host.room.cards = host.room.cards.filter((_, i) => !targets.has(i));
  await saveRoom(env, code, host.room);
  return json({ ok: true, deleted: targets.size, missing, count: host.room.cards.length }, 200, cors);
}

async function clearRoom(request, env, rawCode, cors) {
  const ip = clientIp(request);
  if (!(await rateLimit(env, "clear:" + ip, 20, 3600))) {
    return json({ ok: false, error: "操作太頻密，請稍後再試。" }, 429, cors);
  }
  const code = normalizeCode(rawCode);
  if (!code) return json({ ok: false, error: "課堂編號不正確。" }, 400, cors);

  const parsed = await readJson(request);
  if (parsed.error) return json({ ok: false, error: parsed.error }, parsed.status, cors);

  const host = await loadManagedRoom(request, env, code, parsed.data, cors);
  if (host.error) return host.error;

  host.room.cards = [];
  await saveRoom(env, code, host.room);
  return json({ ok: true, count: 0 }, 200, cors);
}
