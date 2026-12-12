const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const dataDir = path.join(__dirname, '..', 'data');
const configPath = path.join(dataDir, 'autoread.json');

const defaultConfig = {
  enabled: false,
  mode: 'all',
  includeMode: false,
  numberList: [],
};

const supabaseUrl =
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY;

let cachedRemoteConfig = null;
let lastRemoteFetch = 0;

function getServerId() {
  if (process.env.SERVER_ID) return process.env.SERVER_ID;
  const fullUuid = process.env.P_SERVER_UUID;
  return fullUuid ? fullUuid.split('-')[0] : null;
}

function initConfig() {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (!fs.existsSync(configPath)) {
      const initial = {
        ...defaultConfig,
        _hash: JSON.stringify(defaultConfig),
      };
      fs.writeFileSync(configPath, JSON.stringify(initial, null, 2));
      return { ...defaultConfig };
    }

    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const expectedHash = JSON.stringify(defaultConfig);
    if (raw._hash !== expectedHash) {
      const migrated = {
        ...defaultConfig,
        ...(typeof raw.enabled === 'boolean' ? { enabled: raw.enabled } : {}),
        ...(typeof raw.mode === 'string' ? { mode: raw.mode } : {}),
        ...(typeof raw.includeMode === 'boolean'
          ? { includeMode: raw.includeMode }
          : {}),
        ...(Array.isArray(raw.numberList) ? { numberList: raw.numberList } : {}),
        _hash: expectedHash,
      };
      fs.writeFileSync(configPath, JSON.stringify(migrated, null, 2));
      return {
        enabled: Boolean(migrated.enabled),
        mode: ['all', 'dms', 'groups'].includes(migrated.mode)
          ? migrated.mode
          : 'all',
        includeMode: Boolean(migrated.includeMode),
        numberList: Array.isArray(migrated.numberList)
          ? migrated.numberList
          : [],
      };
    }

    return {
      enabled: Boolean(raw.enabled),
      mode: ['all', 'dms', 'groups'].includes(raw.mode) ? raw.mode : 'all',
      includeMode: Boolean(raw.includeMode),
      numberList: Array.isArray(raw.numberList) ? raw.numberList : [],
    };
  } catch {
    return { ...defaultConfig };
  }
}

function getCleanOwnerPhone() {
  try {
    const raw =
      settings.ownerNumber ||
      (Array.isArray(global.owner) ? global.owner[0] : global.owner) ||
      '';
    return String(raw).replace(/\D/g, '');
  } catch {
    return '';
  }
}

function extractPhoneNumber(jid) {
  if (!jid) return '';
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
}

async function queryUserSettings(filterQuery) {
  const res = await fetch(
    `${supabaseUrl}/rest/v1/user_settings?${filterQuery}&select=bot_controls&limit=1`,
    {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
    }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function getActiveAutoreadConfig() {
  const localConfig = initConfig();
  if (!supabaseUrl || !supabaseKey) return localConfig;

  const now = Date.now();
  if (cachedRemoteConfig && now - lastRemoteFetch < 4000) {
    return cachedRemoteConfig;
  }

  try {
    const serverId = getServerId();
    const ownerPhone = getCleanOwnerPhone();
    let row = null;

    if (serverId) {
      row = await queryUserSettings(
        `server_id=eq.${encodeURIComponent(serverId)}`
      );
    }

    if (!row && ownerPhone) {
      row = await queryUserSettings(
        `whatsapp_number=ilike.*${encodeURIComponent(ownerPhone)}*`
      );
    }

    if (!row) {
      row = await queryUserSettings('bot_controls=not.is.null');
    }

    const remote = row?.bot_controls?.autoreadConfig;
    if (!remote) return localConfig;

    cachedRemoteConfig = {
      enabled: Boolean(remote.enabled),
      mode: ['all', 'dms', 'groups'].includes(remote.mode) ? remote.mode : 'all',
      includeMode: Boolean(remote.includeMode),
      numberList: Array.isArray(remote.numberList)
        ? remote.numberList
            .map((n) => String(n).replace(/\D/g, ''))
            .filter((n) => n.length >= 7)
        : [],
    };
    lastRemoteFetch = now;
    return cachedRemoteConfig;
  } catch {
    return localConfig;
  }
}

function isNumberAllowedByConfig(chatId, message, config) {
  if (!Array.isArray(config.numberList) || config.numberList.length === 0) {
    return null;
  }

  const isGroup = chatId?.endsWith('@g.us');
  let phone = '';

  if (isGroup) {
    const participant = message?.key?.participant || message?.participant;
    if (message?.key?.participantAlt?.includes('@s.whatsapp.net')) {
      phone = extractPhoneNumber(message.key.participantAlt);
    } else if (participant && !participant.endsWith('@lid')) {
      phone = extractPhoneNumber(participant);
    } else if (participant) {
      try {
        const store = require('../lib/lightweight_store');
        const contact = store.contacts?.[participant];
        if (contact?.id?.includes('@s.whatsapp.net')) {
          phone = extractPhoneNumber(contact.id);
        }
      } catch {}
    }
  } else if (message?.key?.remoteJidAlt?.includes('@s.whatsapp.net')) {
    phone = extractPhoneNumber(message.key.remoteJidAlt);
  } else {
    phone = extractPhoneNumber(chatId);
  }

  if (!phone || phone.length < 7) return null;

  const found = config.numberList.some(
    (num) => phone === num || phone.endsWith(num) || num.endsWith(phone)
  );

  return config.includeMode ? found : !found;
}

async function isAutoreadEnabled() {
  const config = await getActiveAutoreadConfig();
  return Boolean(config.enabled);
}

async function shouldReadMessage(chatId, message) {
  try {
    const config = await getActiveAutoreadConfig();
    if (!config.enabled) return false;

    const isGroup = String(chatId || '').endsWith('@g.us');
    if (config.mode === 'dms' && isGroup) return false;
    if (config.mode === 'groups' && !isGroup) return false;

    const listCheck = isNumberAllowedByConfig(chatId, message, config);
    if (listCheck !== null && !listCheck) return false;

    return true;
  } catch {
    return false;
  }
}

async function handleAutoread(sock, message) {
  if (!message?.key?.remoteJid) return false;
  if (!(await shouldReadMessage(message.key.remoteJid, message))) return false;

  const botNumber = sock?.user?.id
    ? sock.user.id.split(':')[0] + '@s.whatsapp.net'
    : '';
  const mentioned =
    message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
  if (botNumber && mentioned.some((jid) => jid === botNumber)) return false;

  const key = {
    remoteJid: message.key.remoteJid,
    id: message.key.id,
    participant: message.key.participant,
  };
  await sock.readMessages([key]);
  return true;
}

async function autoreadCommand(sock, chatId, message, args = []) {
  const config = await getActiveAutoreadConfig();
  const sub = String(args[0] || '').toLowerCase();
  const current = initConfig();

  if (sub === 'on' || sub === 'enable') {
    const next = { ...current, enabled: true, _hash: JSON.stringify(defaultConfig) };
    fs.writeFileSync(configPath, JSON.stringify(next, null, 2));
    cachedRemoteConfig = null;
    return sock.sendMessage(chatId, { text: 'Auto-read enabled locally.' }, { quoted: message });
  }

  if (sub === 'off' || sub === 'disable') {
    const next = { ...current, enabled: false, _hash: JSON.stringify(defaultConfig) };
    fs.writeFileSync(configPath, JSON.stringify(next, null, 2));
    cachedRemoteConfig = null;
    return sock.sendMessage(chatId, { text: 'Auto-read disabled locally.' }, { quoted: message });
  }

  return sock.sendMessage(
    chatId,
    {
      text:
        `Auto-Read Status:\n` +
        `• Enabled: ${config.enabled ? 'ON' : 'OFF'}\n` +
        `• Mode: ${config.mode}\n` +
        `• Filter: ${config.includeMode ? 'Include' : 'Exclude'}\n` +
        `• Numbers: ${config.numberList.length}`,
    },
    { quoted: message }
  );
}

module.exports = {
  autoreadCommand,
  isAutoreadEnabled,
  shouldReadMessage,
  handleAutoread,
};
