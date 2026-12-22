const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const CODE_MAP = {
    english: 'en', eng: 'en',
    hausa: 'ha',
    yoruba: 'yo', 'yorùbá': 'yo',
    igbo: 'ig',
    french: 'fr', francais: 'fr', 'français': 'fr',
    german: 'de', deutsch: 'de',
    arabic: 'ar',
    chinese: 'zh',
    hindi: 'hi',
    spanish: 'es', espanol: 'es', 'español': 'es',
    portuguese: 'pt', portugues: 'pt',
    russian: 'ru',
    urdu: 'ur',
    bengali: 'bn',
    pidgin: 'pcm', 'nigerian pidgin': 'pcm',
    italian: 'it', italiano: 'it',
    indonesian: 'id',
    japanese: 'ja',
    swahili: 'sw', kiswahili: 'sw',
    turkish: 'tr',
    korean: 'ko',
    vietnamese: 'vi',
    tamil: 'ta',
};

function normalizeLangCode(val) {
    const cleaned = String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
    if (!cleaned) return '';
    return CODE_MAP[cleaned] || cleaned;
}

function getSupabaseCreds() {
    const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    const key = (
        process.env.SUPABASE_SERVICE_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        ''
    ).trim();
    return { url, key };
}

class LanguageManager {
    constructor() {
        this.defaultLanguage = normalizeLangCode(settings.botLanguage) || 'en';
        this.userLangFile = path.join(__dirname, '../data/user_langs.json');
        this.ownerLangFile = path.join(__dirname, '../data/owner_lang.json');
        this.lastSelectedFile = path.join(__dirname, '../data/last_lang.json');
        this.ownerNumber = String(settings.ownerNumber || '2348144317152').replace(/\D/g, '');
        this.resolvedUserId = process.env.USER_ID || null;
        this.lastSyncAt = 0;
        this.lastLocalWriteAt = 0;
        this.lastRemoteSyncAt = 0;
        this.lastRemoteLanguage = '';
        this.lastPushAt = 0;
        this.syncIntervalMs = 120000;
        this.ensureFiles();
        this.syncFromSupabase(null, true).catch(() => {});

        const timer = setInterval(() => {
            this.syncFromSupabase(null, false).catch(() => {});
        }, this.syncIntervalMs);
        if (typeof timer.unref === 'function') timer.unref();
    }

    ensureFiles() {
        try {
            const dataDir = path.dirname(this.userLangFile);
            if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
            if (!fs.existsSync(this.userLangFile)) fs.writeFileSync(this.userLangFile, JSON.stringify({}, null, 2));
            if (!fs.existsSync(this.ownerLangFile)) {
                fs.writeFileSync(this.ownerLangFile, JSON.stringify({ language: this.defaultLanguage }, null, 2));
            }
            if (!fs.existsSync(this.lastSelectedFile)) {
                const ownerLang = this.readOwnerLangFile() || this.defaultLanguage;
                fs.writeFileSync(this.lastSelectedFile, JSON.stringify({ language: ownerLang, updatedAt: Date.now() }, null, 2));
            }
        } catch (e) {
            console.error('Error creating language files:', e);
        }
    }

    readOwnerLangFile() {
        try {
            if (fs.existsSync(this.ownerLangFile)) {
                const data = JSON.parse(fs.readFileSync(this.ownerLangFile, 'utf8'));
                if (data?.language) return normalizeLangCode(data.language);
            }
        } catch (e) {}
        return null;
    }

    readLastSelectedFile() {
        try {
            if (fs.existsSync(this.lastSelectedFile)) {
                const data = JSON.parse(fs.readFileSync(this.lastSelectedFile, 'utf8'));
                if (data?.language) return normalizeLangCode(data.language);
            }
        } catch (e) {}
        return null;
    }

    isOwnerId(userId) {
        const digits = String(userId || '').replace(/\D/g, '');
        if (!digits || !this.ownerNumber) return false;
        return digits === this.ownerNumber || digits.includes(this.ownerNumber) || this.ownerNumber.includes(digits);
    }

    writeLocalLanguage(userId, langCode, updateOwner = false, fromRemote = false) {
        this.ensureFiles();
        const cleanCode = normalizeLangCode(langCode);
        if (!cleanCode) return;

        const now = Date.now();
        if (!fromRemote) this.lastLocalWriteAt = now;
        fs.writeFileSync(this.lastSelectedFile, JSON.stringify({ language: cleanCode, updatedAt: now }, null, 2));
        if (updateOwner || this.isOwnerId(userId)) {
            fs.writeFileSync(this.ownerLangFile, JSON.stringify({ language: cleanCode }, null, 2));
        }

        let data = {};
        if (fs.existsSync(this.userLangFile)) {
            data = JSON.parse(fs.readFileSync(this.userLangFile, 'utf8'));
        }
        if (userId) {
            data[String(userId)] = cleanCode;
            const digits = String(userId).replace(/\D/g, '');
            if (digits) data[digits] = cleanCode;
        }
        if (this.ownerNumber) data[this.ownerNumber] = cleanCode;
        fs.writeFileSync(this.userLangFile, JSON.stringify(data, null, 2));
    }

    async resolveTargetUserId(userIdOverride = null) {
        if (userIdOverride) {
            this.resolvedUserId = userIdOverride;
            return userIdOverride;
        }
        if (process.env.USER_ID) {
            this.resolvedUserId = process.env.USER_ID;
            return process.env.USER_ID;
        }
        if (this.resolvedUserId) return this.resolvedUserId;

        const { url, key } = getSupabaseCreds();
        if (!url || !key || !this.ownerNumber) return null;

        try {
            const res = await fetch(
                `${url}/rest/v1/user_settings?phone=ilike.*${encodeURIComponent(this.ownerNumber)}*&select=user_id&limit=1`,
                { headers: { apikey: key, Authorization: `Bearer ${key}` } }
            );
            if (!res.ok) return null;
            const rows = await res.json();
            const foundId = rows?.[0]?.user_id || null;
            if (foundId) this.resolvedUserId = foundId;
            return foundId;
        } catch (e) {
            return null;
        }
    }

    async syncFromSupabase(userIdOverride = null, force = false) {
        const now = Date.now();
        if (!force && now - this.lastLocalWriteAt < 15000) {
            return this.readLastSelectedFile() || this.readOwnerLangFile() || null;
        }
        if (!force && now - this.lastSyncAt < 30000) {
            return this.readLastSelectedFile() || this.readOwnerLangFile() || null;
        }
        this.lastSyncAt = now;

        const { url, key } = getSupabaseCreds();
        const userId = await this.resolveTargetUserId(userIdOverride);
        if (!url || !key || !userId) return null;

        try {
            const res = await fetch(
                `${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
                { headers: { apikey: key, Authorization: `Bearer ${key}` } }
            );
            if (!res.ok) return null;
            const rows = await res.json();
            const remoteLang = rows?.[0]?.bot_controls?.language;
            if (remoteLang && typeof remoteLang === 'string') {
                const cleanCode = normalizeLangCode(remoteLang);
                this.lastRemoteSyncAt = Date.now();
                this.lastRemoteLanguage = cleanCode;
                if (cleanCode && cleanCode !== this.readLastSelectedFile()) {
                    this.writeLocalLanguage(this.ownerNumber || userId, cleanCode, true, true);
                }
                return cleanCode;
            }
        } catch (e) {}
        return null;
    }

    async syncFromRemoteNow(userIdOverride = null) {
        return this.syncFromSupabase(userIdOverride, true);
    }

    async pushToSupabase(langCode, userIdOverride = null) {
        const cleanCode = normalizeLangCode(langCode);
        if (!cleanCode) return;

        const now = Date.now();
        if (this.lastRemoteLanguage === cleanCode && now - this.lastRemoteSyncAt < 10000) {
            return;
        }
        if (now - this.lastPushAt < 2000) {
            return;
        }

        const { url, key } = getSupabaseCreds();
        const userId = await this.resolveTargetUserId(userIdOverride);
        if (!url || !key) return;

        const filterQuery = userId
            ? `user_id=eq.${encodeURIComponent(userId)}`
            : this.ownerNumber
                ? `phone=ilike.*${encodeURIComponent(this.ownerNumber)}*`
                : null;
        if (!filterQuery) return;

        try {
            const getRes = await fetch(
                `${url}/rest/v1/user_settings?${filterQuery}&select=user_id,bot_controls&limit=1`,
                { headers: { apikey: key, Authorization: `Bearer ${key}` } }
            );
            if (!getRes.ok) {
                console.error('LanguageManager pushToSupabase GET HTTP:', getRes.status);
                return;
            }
            const rows = await getRes.json();
            const row = rows?.[0];
            if (!row) {
                console.warn('LanguageManager pushToSupabase found no row for:', filterQuery);
                return;
            }

            const targetFilter = row.user_id
                ? `user_id=eq.${encodeURIComponent(row.user_id)}`
                : filterQuery;

            const existingControls =
                row.bot_controls && typeof row.bot_controls === 'object'
                    ? row.bot_controls
                    : {};

            if (normalizeLangCode(existingControls.language) === cleanCode) {
                return;
            }

            this.lastPushAt = Date.now();
            const patchRes = await fetch(
                `${url}/rest/v1/user_settings?${targetFilter}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        apikey: key,
                        Authorization: `Bearer ${key}`,
                        Prefer: 'return=representation',
                    },
                    body: JSON.stringify({
                        bot_controls: { ...existingControls, language: cleanCode },
                    }),
                }
            );
            if (!patchRes.ok) {
                console.error('LanguageManager pushToSupabase PATCH HTTP:', patchRes.status);
                return;
            }
            const updatedRows = await patchRes.json().catch(() => []);
            if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
                console.warn('LanguageManager pushToSupabase matched 0 rows for:', targetFilter);
            }
        } catch (e) {
            console.error('LanguageManager pushToSupabase error:', e.message);
        }
    }

    getLastSelectedLanguage(userId = null) {
        try {
            const digits = String(userId || '').replace(/\D/g, '');
            if (userId && fs.existsSync(this.userLangFile)) {
                const userMap = JSON.parse(fs.readFileSync(this.userLangFile, 'utf8'));
                if (userMap[userId]) return normalizeLangCode(userMap[userId]);
                if (digits && userMap[digits]) return normalizeLangCode(userMap[digits]);
            }
            const lastLang = this.readLastSelectedFile();
            if (lastLang) return lastLang;
            const ownerLang = this.readOwnerLangFile();
            if (ownerLang) return ownerLang;
        } catch (e) {}
        return this.defaultLanguage;
    }

    getUserLanguage(userId) {
        return this.getLastSelectedLanguage(userId);
    }

    getOwnerLanguage() {
        return this.getLastSelectedLanguage(null);
    }

    setUserLanguage(userId, langCode, supabaseUserId = null) {
        try {
            const cleanCode = normalizeLangCode(langCode);
            if (!cleanCode) return false;
            const isOwner = this.isOwnerId(userId) || Boolean(userId);
            this.writeLocalLanguage(userId, cleanCode, isOwner, false);
            this.pushToSupabase(cleanCode, supabaseUserId).catch(() => {});
            return true;
        } catch (e) {
            console.error('Error saving language:', e);
            return false;
        }
    }
}

module.exports = new LanguageManager();
 
