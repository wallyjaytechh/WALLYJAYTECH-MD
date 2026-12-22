// commands/language.js
const langManager = require('../language/manager');
const settings = require('../settings');
const { getCurrentFont, applyFont } = require('./menufont');
const { getCurrentStyle } = require('./menustyle');

// ---- ALL 23 LANGUAGES ----
const languages = {
    'en': 'English',
    'ha': 'Hausa',
    'yo': 'Yoruba',
    'ig': 'Igbo',
    'fr': 'Français',
    'de': 'Deutsch',
    'ar': 'العربية',
    'zh': '中文',
    'hi': 'हिन्दी',
    'es': 'Español',
    'pt': 'Português',
    'ru': 'Русский',
    'ur': 'اردو',
    'bn': 'বাংলা',
    'pcm': 'Pidgin',
    'it': 'Italiano',
    'id': 'Bahasa Indonesia',
    'ja': '日本語',
    'sw': 'Kiswahili',
    'tr': 'Türkçe',
    'ko': '한국어',
    'vi': 'Tiếng Việt',
    'ta': 'தமிழ்'
};

const languageAliases = {
    'english': 'en',
    'eng': 'en',
    'hausa': 'ha',
    'yoruba': 'yo',
    'yorùbá': 'yo',
    'igbo': 'ig',
    'french': 'fr',
    'francais': 'fr',
    'français': 'fr',
    'german': 'de',
    'deutsch': 'de',
    'arabic': 'ar',
    'chinese': 'zh',
    'hindi': 'hi',
    'spanish': 'es',
    'espanol': 'es',
    'español': 'es',
    'portuguese': 'pt',
    'portugues': 'pt',
    'russian': 'ru',
    'urdu': 'ur',
    'bengali': 'bn',
    'pidgin': 'pcm',
    'nigerian pidgin': 'pcm',
    'italian': 'it',
    'italiano': 'it',
    'indonesian': 'id',
    'japanese': 'ja',
    'swahili': 'sw',
    'kiswahili': 'sw',
    'turkish': 'tr',
    'korean': 'ko',
    'vietnamese': 'vi',
    'tamil': 'ta'
};

function resolveLanguageCode(rawInput) {
    const cleaned = String(rawInput || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
    if (!cleaned) return '';
    if (languages[cleaned]) return cleaned;
    return languageAliases[cleaned] || '';
}

// ---- FLAGS FOR EACH LANGUAGE ----
const flags = {
    'en': '🇬🇧', 'ha': '🇳🇬', 'yo': '🇳🇬', 'ig': '🇳🇬',
    'fr': '🇫🇷', 'de': '🇩🇪', 'ar': '🇸🇦', 'zh': '🇨🇳',
    'hi': '🇮🇳', 'es': '🇪🇸', 'pt': '🇵🇹', 'ru': '🇷🇺',
    'ur': '🇵🇰', 'bn': '🇧🇩', 'pcm': '🇳🇬', 'it': '🇮🇹',
    'id': '🇮🇩', 'ja': '🇯🇵', 'sw': '🇹🇿', 'tr': '🇹🇷',
    'ko': '🇰🇷', 'vi': '🇻🇳', 'ta': '🇱🇰'
};

// ---- TRANSLATIONS FOR LANGUAGE COMMAND ----
const langTranslations = {
    'en': {
        title: "LANGUAGE SETTINGS",
        available: "Available Languages:",
        current: "Current",
        usage: "Usage:",
        example: "Example:",
        changed: "Language changed to",
        error: "LANGUAGE ERROR",
        not_found: "Language not found",
        updated: "LANGUAGE UPDATED",
        default: "Default language:"
    },
    'ha': {
        title: "SAITIN HARSHE",
        available: "Harsunan da ake samu:",
        current: "Na yanzu",
        usage: "Amfani:",
        example: "Misali:",
        changed: "An canza harshe zuwa",
        error: "KUSKUREN HARSHE",
        not_found: "Ba a sami harshen ba",
        updated: "HARSHE AN CANJA",
        default: "Harshen asali:"
    },
    'yo': {
        title: "ÈTÒ ÈDÈ",
        available: "Àwọn èdè ti o wa:",
        current: "Lọwọlọwọ",
        usage: "Àmúlò:",
        example: "Àpẹẹrẹ:",
        changed: "Èdè yipada si",
        error: "ÀSÌSÈ ÈDÈ",
        not_found: "Èdè ko si",
        updated: "ÈDÈ TI YỌ",
        default: "Èdè àyànfẹ́:"
    },
    'ig': {
        title: "NTỌALA ASỤSỤ",
        available: "Asụsụ dị:",
        current: "Ugbu a",
        usage: "Ojiji:",
        example: "Ọmụmaatụ:",
        changed: "Agbanweela asụsụ gaa",
        error: "NJEHIE ASỤSỤ",
        not_found: "Ahụghị asụsụ",
        updated: "EMELITE ASỤSỤ",
        default: "Asụsụ ndabara:"
    },
    'fr': {
        title: "PARAMÈTRES DE LANGUE",
        available: "Langues disponibles:",
        current: "Actuelle",
        usage: "Utilisation:",
        example: "Exemple:",
        changed: "Langue changée en",
        error: "ERREUR DE LANGUE",
        not_found: "Langue non trouvée",
        updated: "LANGUE MODIFIÉE",
        default: "Langue par défaut:"
    },
    'de': {
        title: "SPRACHEINSTELLUNGEN",
        available: "Verfügbare Sprachen:",
        current: "Aktuell",
        usage: "Verwendung:",
        example: "Beispiel:",
        changed: "Sprache geändert zu",
        error: "SPRACHFEHLER",
        not_found: "Sprache nicht gefunden",
        updated: "SPRACHE AKTUALISIERT",
        default: "Standardsprache:"
    },
    'ar': {
        title: "إعدادات اللغة",
        available: "اللغات المتاحة:",
        current: "الحالية",
        usage: "الاستخدام:",
        example: "مثال:",
        changed: "تم تغيير اللغة إلى",
        error: "خطأ في اللغة",
        not_found: "اللغة غير موجودة",
        updated: "تم تحديث اللغة",
        default: "اللغة الافتراضية:"
    },
    'zh': {
        title: "语言设置",
        available: "可用语言:",
        current: "当前",
        usage: "使用方法:",
        example: "示例:",
        changed: "语言已更改为",
        error: "语言错误",
        not_found: "找不到该语言",
        updated: "语言已更新",
        default: "默认语言:"
    },
    'hi': {
        title: "भाषा सेटिंग्स",
        available: "उपलब्ध भाषाएँ:",
        current: "वर्तमान",
        usage: "उपयोग:",
        example: "उदाहरण:",
        changed: "भाषा बदलकर की गई",
        error: "भाषा त्रुटि",
        not_found: "भाषा नहीं मिली",
        updated: "भाषा अपडेट की गई",
        default: "डिफ़ॉल्ट भाषा:"
    },
    'es': {
        title: "CONFIGURACIÓN DE IDIOMA",
        available: "Idiomas disponibles:",
        current: "Actual",
        usage: "Uso:",
        example: "Ejemplo:",
        changed: "Idioma cambiado a",
        error: "ERROR DE IDIOMA",
        not_found: "Idioma no encontrado",
        updated: "IDIOMA ACTUALIZADO",
        default: "Idioma predeterminado:"
    },
    'pt': {
        title: "CONFIGURAÇÕES DE IDIOMA",
        available: "Idiomas disponíveis:",
        current: "Atual",
        usage: "Uso:",
        example: "Exemplo:",
        changed: "Idioma alterado para",
        error: "ERRO DE IDIOMA",
        not_found: "Idioma não encontrado",
        updated: "IDIOMA ATUALIZADO",
        default: "Idioma padrão:"
    },
    'ru': {
        title: "НАСТРОЙКИ ЯЗЫКА",
        available: "Доступные языки:",
        current: "Текущий",
        usage: "Использование:",
        example: "Пример:",
        changed: "Язык изменен на",
        error: "ОШИБКА ЯЗЫКА",
        not_found: "Язык не найден",
        updated: "ЯЗЫК ОБНОВЛЕН",
        default: "Язык по умолчанию:"
    },
    'ur': {
        title: "زبان کی ترتیبات",
        available: "دستیاب زبانیں:",
        current: "موجودہ",
        usage: "استعمال:",
        example: "مثال:",
        changed: "زبان تبدیل کر دی گئی",
        error: "زبان کی خرابی",
        not_found: "زبان نہیں ملی",
        updated: "زبان اپ ڈیٹ کر دی گئی",
        default: "طے شدہ زبان:"
    },
    'bn': {
        title: "ভাষা সেটিংস",
        available: "উপলভ্য ভাষা:",
        current: "বর্তমান",
        usage: "ব্যবহার:",
        example: "উদাহরণ:",
        changed: "ভাষা পরিবর্তন করা হয়েছে",
        error: "ভাষা ত্রুটি",
        not_found: "ভাষা পাওয়া যায়নি",
        updated: "ভাষা আপডেট করা হয়েছে",
        default: "ডিফল্ট ভাষা:"
    },
    'pcm': {
        title: "LANGUAGE SETTINGS",
        available: "Languages wey dey:",
        current: "Current",
        usage: "How to use:",
        example: "Example:",
        changed: "Language don change to",
        error: "LANGUAGE ERROR",
        not_found: "Language no dey",
        updated: "LANGUAGE DON CHANGE",
        default: "Default language:"
    },
    'it': {
        title: "IMPOSTAZIONI LINGUA",
        available: "Lingue disponibili:",
        current: "Corrente",
        usage: "Utilizzo:",
        example: "Esempio:",
        changed: "Lingua cambiata in",
        error: "ERRORE LINGUA",
        not_found: "Lingua non trovata",
        updated: "LINGUA AGGIORNATA",
        default: "Lingua predefinita:"
    },
    'id': {
        title: "PENGATURAN BAHASA",
        available: "Bahasa yang tersedia:",
        current: "Saat ini",
        usage: "Penggunaan:",
        example: "Contoh:",
        changed: "Bahasa diubah menjadi",
        error: "KESALAHAN BAHASA",
        not_found: "Bahasa tidak ditemukan",
        updated: "BAHASA DIPERBARUI",
        default: "Bahasa default:"
    },
    'ja': {
        title: "言語設定",
        available: "利用可能な言語:",
        current: "現在",
        usage: "使用方法:",
        example: "例:",
        changed: "言語がに変更されました",
        error: "言語エラー",
        not_found: "言語が見つかりません",
        updated: "言語が更新されました",
        default: "デフォルト言語:"
    },
    'sw': {
        title: "MAPANGILIO YA LUGHA",
        available: "Lugha zinazopatikana:",
        current: "Sasa",
        usage: "Matumizi:",
        example: "Mfano:",
        changed: "Lugha imebadilishwa kwenda",
        error: "KOSA LA LUGHA",
        not_found: "Lugha haipatikani",
        updated: "LUGHA IMESASISHWA",
        default: "Lugha chaguo-msingi:"
    },
    'tr': {
        title: "DİL AYARLARI",
        available: "Mevcut diller:",
        current: "Mevcut",
        usage: "Kullanım:",
        example: "Örnek:",
        changed: "Dil olarak değiştirildi",
        error: "DİL HATASI",
        not_found: "Dil bulunamadı",
        updated: "DİL GÜNCELLENDİ",
        default: "Varsayılan dil:"
    },
    'ko': {
        title: "언어 설정",
        available: "사용 가능한 언어:",
        current: "현재",
        usage: "사용법:",
        example: "예시:",
        changed: "언어가 변경되었습니다",
        error: "언어 오류",
        not_found: "언어를 찾을 수 없음",
        updated: "언어가 업데이트되었습니다",
        default: "기본 언어:"
    },
    'vi': {
        title: "CÀI ĐẶT NGÔN NGỮ",
        available: "Ngôn ngữ có sẵn:",
        current: "Hiện tại",
        usage: "Cách sử dụng:",
        example: "Ví dụ:",
        changed: "Ngôn ngữ đã được thay đổi thành",
        error: "LỖI NGÔN NGỮ",
        not_found: "Không tìm thấy ngôn ngữ",
        updated: "NGÔN NGỮ ĐÃ CẬP NHẬT",
        default: "Ngôn ngữ mặc định:"
    },
    'ta': {
        title: "மொழி அமைப்புகள்",
        available: "கிடைக்கும் மொழிகள்:",
        current: "தற்போதைய",
        usage: "பயன்பாடு:",
        example: "எடுத்துக்காட்டு:",
        changed: "மொழி மாற்றப்பட்டது",
        error: "மொழி பிழை",
        not_found: "மொழி கிடைக்கவில்லை",
        updated: "மொழி புதுப்பிக்கப்பட்டது",
        default: "இயல்புநிலை மொழி:"
    }
};

function getTranslation(langCode, key) {
    const resolved = resolveLanguageCode(langCode) || 'en';
    return langTranslations[resolved]?.[key] || langTranslations['en'][key] || key;
}

// ---- BUILD STYLED MESSAGE ----
function buildStyledMessage(styleId, title, contentLines) {
    if (styleId === 1) {
        let menu = `╭──◆「 *${title}* 」◆\n├\n`;
        for (const line of contentLines) menu += `├◇ ${line}\n`;
        menu += `├\n╰─┬─★─☆─♪♪─◆\n\n╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
        return menu;
    }
    if (styleId === 2) {
        let menu = `◈──────────────────────◈\n           *${title}*\n◈──────────────────────◈\n\n`;
        for (const line of contentLines) menu += `▤ ${line}\n`;
        menu += `◈──────────────────────◈\n\n◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
        return menu;
    }
    if (styleId === 3) {
        let menu = `╔══════════════════╗\n║ *${title}*\n║ ══════════════════\n`;
        for (const line of contentLines) menu += `║ ${line}\n`;
        menu += `╚══════════════════╝\n\n╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝`;
        return menu;
    }
    if (styleId === 4) {
        let menu = `╭──〔 *${title}* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n`;
        for (const line of contentLines) menu += `║☠║ ${line}\n`;
        menu += `║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂`;
        return menu;
    }
    if (styleId === 5) {
        let menu = `  🌀◈── *${title}* ──◈❃🌸❃\n\n╭──────────●●➤\n`;
        for (const line of contentLines) menu += `┊ ${line}\n`;
        menu += `╰──────·••─────•────●○\n\n╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○`;
        return menu;
    }
    if (styleId === 6) {
        let menu = `╭──〈 *${title}* 〉──💕⃝🕊️\n`;
        for (const line of contentLines) menu += `⚚  ${line}\n`;
        menu += `╰────────────────✌︎㋡\n\n╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡`;
        return menu;
    }
    if (styleId === 7) {
        let menu = `╔══════════════════❥❥❥\n✧  *${title}*\n╚══════════════════❥❥❥\n`;
        for (const line of contentLines) menu += `✧  ${line}\n`;
        menu += `\n╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥`;
        return menu;
    }
    let menu = `╭──◆「 *${title}* 」◆\n├\n`;
    for (const line of contentLines) menu += `├◇ ${line}\n`;
    menu += `├\n╰─┬─★─☆─♪♪─◆\n\n╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
    return menu;
}

async function resolveSenderDigits(sock, message) {
    const raw = message?.key?.participant || message?.key?.remoteJid || '';
    const alt = message?.key?.participantAlt || message?.key?.remoteJidAlt || '';
    const candidates = [alt, raw];
    for (const jid of candidates) {
        const str = String(jid || '');
        if (str.endsWith('@s.whatsapp.net')) {
            const d = str.split('@')[0].split(':')[0].replace(/\D/g, '');
            if (d.length >= 7) return d;
        }
    }
    if (String(raw).endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(raw);
            const d = String(pn || '').split('@')[0].split(':')[0].replace(/\D/g, '');
            if (d.length >= 7) return d;
        } catch {}
    }
    return String(raw).split('@')[0].split(':')[0].replace(/\D/g, '');
}

async function languageCommand(sock, chatId, message) {
    try {
        const userId = await resolveSenderDigits(sock, message);
        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            '';
        const args = text.trim().split(/\s+/).slice(1);

        const fontId = getCurrentFont();
        const styleId = getCurrentStyle();

        const currentLang = resolveLanguageCode(langManager.getUserLanguage(userId)) || 'en';
        const t = (key) => getTranslation(currentLang, key);

        if (!args.length) {
            const content = [`🌐 ${t('available')}`, ''];
            const defaultLang = resolveLanguageCode(settings.botLanguage) || 'en';
            content.push(`📌 ${t('default')} ${languages[defaultLang]} (${defaultLang})`, '');

            for (const [code, name] of Object.entries(languages)) {
                const marker = code === currentLang ? ' ✅' : (code === defaultLang ? ' ⭐' : '');
                content.push(`├◇ ${flags[code] || '🌐'} ${code}: ${name}${marker}`);
            }

            content.push('', `*${t('usage')}* .language <code>`, `*${t('example')}* .language en`);

            let messageText = buildStyledMessage(styleId, t('title'), content);
            messageText = applyFont(messageText, fontId);
            return sock.sendMessage(chatId, { text: messageText }, { quoted: message });
        }

        const rawArg = args.join(' ');
        const langCode = resolveLanguageCode(rawArg);

        if (!langCode || !languages[langCode]) {
            const content = [`❌ ${t('not_found')}: "${rawArg}"`];
            let messageText = buildStyledMessage(styleId, t('error'), content);
            messageText = applyFont(messageText, fontId);
            return sock.sendMessage(chatId, { text: messageText }, { quoted: message });
        }

        const supabaseUserId = sock?.slotMeta?.userId || process.env.USER_ID || null;
        langManager.setUserLanguage(userId, langCode, supabaseUserId);

        const newT = (key) => getTranslation(langCode, key);
        const content = [`✅ ${newT('changed')} *${languages[langCode]}* (${langCode})`];

        let messageText = buildStyledMessage(styleId, newT('updated'), content);
        messageText = applyFont(messageText, fontId);
        await sock.sendMessage(chatId, { text: messageText }, { quoted: message });
    } catch (error) {
        console.error('Language command error:', error);
        await sock.sendMessage(chatId, { text: '❌ Error changing language' }, { quoted: message });
    }
}

module.exports = languageCommand;
