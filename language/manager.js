const fs = require('fs');
const path = require('path');
const settings = require('../settings');

function getSupabaseCreds() {
    const url = (
        process.env.SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        ''
    ).trim();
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
        this.defaultLanguage = settings.botLanguage || 'en';
        this.userLangFile = path.join(__dirname, '../data/user_langs.json');
        this.ownerLangFile = path.join(__dirname, '../data/owner_lang.json');
        this.lastSelectedFile = path.join(__dirname, '../data/last_lang.json');
        this.ownerNumber = String(settings.ownerNumber || '2348144317152').replace(/\D/g, '');
        this.resolvedUserId = process.env.USER_ID || null;
        this.lastSyncAt = 0;
        this.syncIntervalMs = 120000; // 2 minutes instead of 4 seconds
        this.ensureFiles();
        this.syncFromSupabase(null, true).catch(() => {});

        setInterval(() => {
            this.syncFromSupabase(null, false).catch(() => {});
        }, this.syncIntervalMs);
    }

    ensureFiles() {
        try {
            const dataDir = path.dirname(this.userLangFile);
            if (!fs.existsSync(dataDir)) {
                fs.mkdirSync(dataDir, { recursive: true });
            }

            if (!fs.existsSync(this.userLangFile)) {
                fs.writeFileSync(this.userLangFile, JSON.stringify({}, null, 2));
            }

            if (!fs.existsSync(this.ownerLangFile)) {
                fs.writeFileSync(
                    this.ownerLangFile,
                    JSON.stringify({ language: this.defaultLanguage }, null, 2)
                );
            }

            if (!fs.existsSync(this.lastSelectedFile)) {
                const ownerLang = this.readOwnerLangFile() || this.defaultLanguage;
                fs.writeFileSync(
                    this.lastSelectedFile,
                    JSON.stringify({ language: ownerLang, updatedAt: Date.now() }, null, 2)
                );
            }
        } catch (e) {
            console.error('Error creating language files:', e);
        }
    }

    readOwnerLangFile() {
        try {
            if (fs.existsSync(this.ownerLangFile)) {
                const data = JSON.parse(fs.readFileSync(this.ownerLangFile, 'utf8'));
                if (data?.language) return String(data.language).toLowerCase().trim();
            }
        } catch (e) {}
        return null;
    }

    readLastSelectedFile() {
        try {
            if (fs.existsSync(this.lastSelectedFile)) {
                const data = JSON.parse(fs.readFileSync(this.lastSelectedFile, 'utf8'));
                if (data?.language) return String(data.language).toLowerCase().trim();
            }
        } catch (e) {}
        return null;
    }

    isOwnerId(userId) {
        const digits = String(userId || '').replace(/\D/g, '');
        if (!digits || !this.ownerNumber) return false;
        return (
            digits === this.ownerNumber ||
            digits.includes(this.ownerNumber) ||
            this.ownerNumber.includes(digits)
        );
    }

    writeLocalLanguage(userId, langCode, updateOwner = false) {
        this.ensureFiles();
        const cleanCode = String(langCode || '').toLowerCase().trim();
        if (!cleanCode) return;

        fs.writeFileSync(
            this.lastSelectedFile,
            JSON.stringify({ language: cleanCode, updatedAt: Date.now() }, null, 2)
        );

        if (updateOwner || this.isOwnerId(userId)) {
            fs.writeFileSync(
                this.ownerLangFile,
                JSON.stringify({ language: cleanCode }, null, 2)
            );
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
                {
                    headers: {
                        apikey: key,
                        Authorization: `Bearer ${key}`,
                    },
                }
            );
            if (!res.ok) return null;
            const rows = await res.json();
            const foundId = rows?.[0]?.user_id || null;
            if (foundId) {
                this.resolvedUserId = foundId;
            }
            return foundId;
        } catch (e) {
            return null;
        }
    }

    async syncFromSupabase(userIdOverride = null, force = false) {
        const now = Date.now();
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
                {
                    headers: {
                        apikey: key,
                        Authorization: `Bearer ${key}`,
                    },
                }
            );
            if (!res.ok) {
                console.error('LanguageManager syncFromSupabase HTTP:', res.status);
                return null;
            }
            const rows = await res.json();
            const remoteLang = rows?.[0]?.bot_controls?.language;
            if (remoteLang && typeof remoteLang === 'string') {
                const cleanCode = remoteLang.toLowerCase().trim();
                const currentLocal = this.readLastSelectedFile();
                if (cleanCode !== currentLocal) {
                    this.writeLocalLanguage(this.ownerNumber || userId, cleanCode, true);
                }
                return cleanCode;
            }
        } catch (e) {
            console.error('LanguageManager syncFromSupabase error:', e.message);
        }
        return null;
    }

    async pushToSupabase(langCode, userIdOverride = null) {
        const { url, key } = getSupabaseCreds();
        const userId = await this.resolveTargetUserId(userIdOverride);
        if (!url || !key || !userId) return;

        try {
            const getRes = await fetch(
                `${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
                {
                    headers: {
                        apikey: key,
                        Authorization: `Bearer ${key}`,
                    },
                }
            );
            if (!getRes.ok) {
                console.error('LanguageManager pushToSupabase GET HTTP:', getRes.status);
                return;
            }
            const rows = await getRes.json();
            const existingControls =
                rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                    ? rows[0].bot_controls
                    : {};

            const patchRes = await fetch(
                `${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        apikey: key,
                        Authorization: `Bearer ${key}`,
                    },
                    body: JSON.stringify({
                        bot_controls: {
                            ...existingControls,
                            language: langCode,
                        },
                    }),
                }
            );
            if (!patchRes.ok) {
                console.error('LanguageManager pushToSupabase PATCH HTTP:', patchRes.status);
            }
        } catch (e) {
            console.error('LanguageManager pushToSupabase error:', e.message);
        }
    }

    getLastSelectedLanguage(userId = null) {
        try {
            const lastLang = this.readLastSelectedFile();
            if (lastLang) return lastLang;

            const digits = String(userId || '').replace(/\D/g, '');
            if (userId && fs.existsSync(this.userLangFile)) {
                const userMap = JSON.parse(fs.readFileSync(this.userLangFile, 'utf8'));
                if (userMap[userId]) return userMap[userId];
                if (digits && userMap[digits]) return userMap[digits];
            }

            const ownerLang = this.readOwnerLangFile();
            if (ownerLang && ownerLang !== 'en') return ownerLang;

            if (fs.existsSync(this.userLangFile)) {
                const userMap = JSON.parse(fs.readFileSync(this.userLangFile, 'utf8'));
                const values = Object.values(userMap || {});
                if (values.length > 0) return values[values.length - 1];
            }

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

    setUserLanguage(userId, langCode) {
        try {
            const cleanCode = String(langCode || '').toLowerCase().trim();
            if (!cleanCode) return false;
            const isOwner = this.isOwnerId(userId) || Boolean(userId);
            this.writeLocalLanguage(userId, cleanCode, isOwner);
            this.pushToSupabase(cleanCode).catch(() => {});
            return true;
        } catch (e) {
            console.error('Error saving language:', e);
            return false;
        }
    }
}

module.exports = new LanguageManager();
