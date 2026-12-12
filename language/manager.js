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
        this.ownerNumber = String(settings.ownerNumber || '2348144317152').replace(/\D/g, '');
        this.ensureFiles();
        this.syncFromSupabase().catch(() => {});
    }

    ensureFiles() {
        try {
            if (!fs.existsSync(this.userLangFile)) {
                const dir = path.dirname(this.userLangFile);
                if (!fs.existsSync(dir)) {
                    fs.mkdirSync(dir, { recursive: true });
                }
                fs.writeFileSync(this.userLangFile, JSON.stringify({}, null, 2));
            }

            if (!fs.existsSync(this.ownerLangFile)) {
                const dir = path.dirname(this.ownerLangFile);
                if (!fs.existsSync(dir)) {
                    fs.mkdirSync(dir, { recursive: true });
                }
                fs.writeFileSync(
                    this.ownerLangFile,
                    JSON.stringify({ language: this.defaultLanguage }, null, 2)
                );
            }
        } catch (e) {
            console.error('Error creating language files:', e);
        }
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

    writeLocalLanguage(userId, langCode, forceOwner = false) {
        this.ensureFiles();
        const cleanCode = String(langCode || '').toLowerCase().trim();
        if (!cleanCode) return;

        if (forceOwner || this.isOwnerId(userId)) {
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

    async syncFromSupabase(userIdOverride = null) {
        const { url, key } = getSupabaseCreds();
        const userId = userIdOverride || process.env.USER_ID;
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
            if (!res.ok) return null;
            const rows = await res.json();
            const remoteLang = rows?.[0]?.bot_controls?.language;
            if (remoteLang && typeof remoteLang === 'string') {
                this.writeLocalLanguage(this.ownerNumber || userId, remoteLang, true);
                return remoteLang;
            }
        } catch (e) {}
        return null;
    }

    async pushToSupabase(langCode, userIdOverride = null) {
        const { url, key } = getSupabaseCredentials();
        const userId = userIdOverride || process.env.USER_ID;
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
            if (!getRes.ok) return;
            const rows = await getRes.json();
            const existingControls =
                rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                    ? rows[0].bot_controls
                    : {};

            await fetch(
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
        } catch (e) {}
    }

    getLastSelectedLanguage(userId = null) {
        try {
            const digits = String(userId || '').replace(/\D/g, '');
            if (userId && fs.existsSync(this.userLangFile)) {
                const userMap = JSON.parse(fs.readFileSync(this.userLangFile, 'utf8'));
                if (userMap[userId]) return userMap[userId];
                if (digits && userMap[digits]) return userMap[digits];
            }
            if (fs.existsSync(this.ownerLangFile)) {
                const ownerData = JSON.parse(fs.readFileSync(this.ownerLangFile, 'utf8'));
                if (ownerData.language) return ownerData.language;
            }
            if (fs.existsSync(this.userLangFile)) {
                const userMap = JSON.parse(fs.readFileSync(this.userLangFile, 'utf8'));
                const values = Object.values(userMap || {});
                if (values.length > 0) return values[values.length - 1];
            }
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
            const isOwner = this.isOwnerId(userId);
            this.writeLocalLanguage(userId, langCode, isOwner);
            if (isOwner) {
                this.pushToSupabase(langCode).catch(() => {});
            }
            return true;
        } catch (e) {
            console.error('Error saving language:', e);
            return false;
        }
    }
}

module.exports = new LanguageManager();
