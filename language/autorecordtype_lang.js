const { SUPPORTED_LANGUAGES, RTL_LANGUAGES, isRtlLang } = require('./autoread_lang');
const stripDiacritics = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const AUTORECORDTYPE_I18N = {
    en: {
        cmdName: 'autorecordtype', cmdOn: 'on', cmdOff: 'off', cmdDuration: 'duration', cmdInfinite: 'infinite',
        cmdAll: 'all', cmdGroups: 'groups', cmdUnlockedGroups: 'unlockedgroups', cmdLockedGroups: 'lockedgroups', cmdDms: 'dms',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'add', cmdRemove: 'remove', cmdClear: 'clear', cmdList: 'list', cmdStatus: 'status',
        numsHint: '<numbers>', numHint: '<number>', settingsTitle: 'AUTO-RECORD & TYPE SETTINGS', cmdsTitle: 'AUTO-RECORD & TYPE CMDS',
        status: 'Status', duration: 'Duration', infinite: 'Infinite', allChats: 'All Chats', groups: 'Groups',
        unlockedGroups: 'Unlocked Groups', lockedGroups: 'Locked Groups', dms: 'DMs', filter: 'Filter',
        sessions: 'Active Sessions', inc: 'Include', exc: 'Exclude', include: 'Include', exclude: 'Exclude', none: 'None',
        on: 'Enabled', off: 'Disabled', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ALREADY ENABLED', alreadyEnabledLine: 'Auto-Record & Type is already *ON*.',
        alreadyDisabledTitle: 'ALREADY DISABLED', alreadyDisabledLine: 'Auto-Record & Type is already *OFF*.',
        alreadySetTitle: 'ALREADY SET', alreadyAddedTitle: 'ALREADY IN LIST', alreadyInListTip: 'Number is already saved in that list.',
        notInListTitle: 'NOT IN LIST', nothingToRemoveTip: 'Number was not found in that list.',
        alreadyEmptyTitle: 'ALREADY EMPTY', listEmptyTip: 'List is already empty.',
        missingNumTitle: 'MISSING NUMBER', missingNumLine: 'Provide at least 1 number with country code.',
    },
    ha: {
        cmdName: 'rikodi_da_rubutu', cmdOn: 'kunna', cmdOff: 'kashe', cmdDuration: 'lokaci', cmdInfinite: 'marar_iyaka',
        cmdAll: 'duk', cmdGroups: 'ƙungiyoyi', cmdUnlockedGroups: 'ƙungiyoyi_buɗe', cmdLockedGroups: 'ƙungiyoyi_rufe', cmdDms: 'saƙo',
        cmdInc: 'haɗa', cmdExc: 'cire', cmdAdd: 'ƙara', cmdRemove: 'cire', cmdClear: 'share', cmdList: 'jeri', cmdStatus: 'matsayi',
        numsHint: '<lambobi>', numHint: '<lamba>', settingsTitle: 'SAITIN RIKODI DA RUBUTU', cmdsTitle: 'UMARNIN RIKODI DA RUBUTU',
        status: 'Matsayi', duration: 'Lokaci', infinite: 'Marar iyaka', allChats: 'Duk Hira', groups: 'Ƙungiyoyi',
        unlockedGroups: 'Ƙungiyoyi A Buɗe', lockedGroups: 'Ƙungiyoyi A Rufe', dms: 'Saƙo', filter: 'Tacewa',
        sessions: 'Zaman Aiki', inc: 'Haɗawa', exc: 'Cirewa', include: 'Haɗawa', exclude: 'Cirewa', none: 'Babu',
        on: 'A kunne', off: 'A kashe', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'TUNI YANA A KUNNE', alreadyEnabledLine: 'Rikodi da rubutu ya riga ya *KUNNA*.',
        alreadyDisabledTitle: 'TUNI YA KASHE', alreadyDisabledLine: 'Rikodi da rubutu ya riga ya *KASHE*.',
        alreadySetTitle: 'TUN AN SAITA', alreadyAddedTitle: 'TUNI YANA CIKIN JERI', alreadyInListTip: 'An riga an adana lambar a jerin.',
        notInListTitle: 'BABU A JERI', nothingToRemoveTip: 'Ba a sami lambar a jerin ba.',
        alreadyEmptyTitle: 'TUN YANA FANKO', listEmptyTip: 'Jeri ya riga ya kasance fanko.',
        missingNumTitle: 'BABU LAMBA', missingNumLine: 'Saka aƙalla lamba 1 mai lambar ƙasa.',
    },
    yo: {
        cmdName: 'ìgbàsílẹ̀_àti_ìtẹ̀wé', cmdOn: 'tan', cmdOff: 'pa', cmdDuration: 'àkókò', cmdInfinite: 'àìlópin',
        cmdAll: 'gbogbo', cmdGroups: 'àwọn_ẹgbẹ́', cmdUnlockedGroups: 'ẹgbẹ́_ṣíṣí', cmdLockedGroups: 'ẹgbẹ́_títìpa', cmdDms: 'ìkọ̀kọ̀',
        cmdInc: 'fì', cmdExc: 'yọ̀', cmdAdd: 'fìkún', cmdRemove: 'yọ̀kúrò', cmdClear: 'kọ́', cmdList: 'àkójọ', cmdStatus: 'ipò',
        numsHint: '<nọ́mbà>', numHint: '<nọ́mbà>', settingsTitle: 'ÈTÒ ÌGBÀSÍLẸ̀ ÀTI ÌTẸ̀WÉ', cmdsTitle: 'ÀṢẸ ÌGBÀSÍLẸ̀ ÀTI ÌTẸ̀WÉ',
        status: 'Ipò', duration: 'Àkókò', infinite: 'Àìlópin', allChats: 'Gbogbo Ìjíròrò', groups: 'Àwọn Ẹgbẹ́',
        unlockedGroups: 'Ẹgbẹ́ Ṣíṣí', lockedGroups: 'Ẹgbẹ́ Títìpa', dms: 'Ìkọ̀kọ̀', filter: 'Àṣàyàn',
        sessions: 'Àwọn Ìgbà Ṣíṣẹ́', inc: 'Fì kún', exc: 'Yọ̀ kúrò', include: 'Fì kún', exclude: 'Yọ̀ kúrò', none: 'Kò sí',
        on: 'Ṣiṣẹ́', off: 'Pípà', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'TI ṢIṢẸ́ TẸ́LẸ̀', alreadyEnabledLine: 'Ìgbàsílẹ̀ àti ìtẹ̀wé ti wà ní *ṢIṢẸ́* tẹ́lẹ̀.',
        alreadyDisabledTitle: 'TI PA TẸ́LẸ̀', alreadyDisabledLine: 'Ìgbàsílẹ̀ àti ìtẹ̀wé ti wà ní *PÍPÀ* tẹ́lẹ̀.',
        alreadySetTitle: 'TI WÀ NÍBẸ̀', alreadyAddedTitle: 'TI WÀ NÍ ÀKÓJỌ', alreadyInListTip: 'Nọ́mbà náà wà nínú àkójọ tẹ́lẹ̀.',
        notInListTitle: 'KÒ SÍ NÍ ÀKÓJỌ', nothingToRemoveTip: 'A kò rí nọ́mbà náà nínú àkójọ.',
        alreadyEmptyTitle: 'TI ṢÓFO TẸ́LẸ̀', listEmptyTip: 'Àkójọ náà ti ṣófo tẹ́lẹ̀.',
        missingNumTitle: 'KÒ SÍ NỌ́MBÀ', missingNumLine: 'Tẹ nọ́mbà kan pẹ̀lú kọ́ọ̀dù orílẹ̀-èdè.',
    },
    ig: {
        cmdName: 'ndekọ_na_ịdepụ', cmdOn: 'gbanye', cmdOff: 'gbanyụọ', cmdDuration: 'oge', cmdInfinite: 'enweghị_njedebe',
        cmdAll: 'nile', cmdGroups: 'otu', cmdUnlockedGroups: 'otu_megoro', cmdLockedGroups: 'otu_akpọchiri', cmdDms: 'nzuzo',
        cmdInc: 'tin', cmdExc: 'wep', cmdAdd: 'tinye', cmdRemove: 'wepụ', cmdClear: 'kpochapụ', cmdList: 'ndepụta', cmdStatus: 'ọnọdụ',
        numsHint: '<nọmba>', numHint: '<nọmba>', settingsTitle: 'NTỌALA NDEKỌ NA ỊDEPỤ', cmdsTitle: 'IWU NDEKỌ NA ỊDEPỤ',
        status: 'Ọnọdụ', duration: 'Oge', infinite: 'Enweghị njedebe', allChats: 'Mkparịta Ụka Nile', groups: 'Otu',
        unlockedGroups: 'Otu Megoro', lockedGroups: 'Otu Akpọchiri', dms: 'Nzuzo', filter: 'Nzacha',
        sessions: 'Oge Na-Arụ Ọrụ', inc: 'Tinye', exc: 'Wepụ', include: 'Tinye', exclude: 'Wepụ', none: 'Ọ dịghị',
        on: 'Gbanyere', off: 'Gbanyụrụ', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'AGBANYEWOLA', alreadyEnabledLine: 'Ndekọ na ịdepụ agbanyewola *ON*.',
        alreadyDisabledTitle: 'AGBANYỤWOLA', alreadyDisabledLine: 'Ndekọ na ịdepụ agbanyụwola *OFF*.',
        alreadySetTitle: 'EDOWOLA', alreadyAddedTitle: 'DỊ NA NDEPỤTA', alreadyInListTip: 'Echekwawola nọmba ahụ na ndepụta.',
        notInListTitle: 'ANỌGHỊ NA NDEPỤTA', nothingToRemoveTip: 'Ahụghị nọmba ahụ na ndepụta.',
        alreadyEmptyTitle: 'Ọ BỤ EFUFU MBỤ', listEmptyTip: 'Ndepụta ahụ tọgbọrọ chakoo.',
        missingNumTitle: 'ENWEGHỊ NỌMBA', missingNumLine: 'Tinye opekata mpe 1 nọmba na koodu obodo.',
    },
    fr: {
        cmdName: 'enregfrappeauto', cmdOn: 'activer', cmdOff: 'desactiver', cmdDuration: 'duree', cmdInfinite: 'infini',
        cmdAll: 'tous', cmdGroups: 'groupes', cmdUnlockedGroups: 'groupesdebloques', cmdLockedGroups: 'groupesverrouilles', cmdDms: 'prives',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'ajouter', cmdRemove: 'retirer', cmdClear: 'vider', cmdList: 'liste', cmdStatus: 'statut',
        numsHint: '<numéros>', numHint: '<numéro>', settingsTitle: 'RÉGLAGES ENREG & FRAPPE AUTO', cmdsTitle: 'CMDS ENREG & FRAPPE AUTO',
        status: 'Statut', duration: 'Durée', infinite: 'Infini', allChats: 'Tous les chats', groups: 'Groupes',
        unlockedGroups: 'Groupes débloqués', lockedGroups: 'Groupes verrouillés', dms: 'Privés', filter: 'Filtre',
        sessions: 'Sessions actives', inc: 'Inclure', exc: 'Exclure', include: 'Inclure', exclude: 'Exclure', none: 'Aucun',
        on: 'Activé', off: 'Désactivé', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'DÉJÀ ACTIVÉ', alreadyEnabledLine: 'Enreg & frappe auto est déjà *ACTIVÉ*.',
        alreadyDisabledTitle: 'DÉJÀ DÉSACTIVÉ', alreadyDisabledLine: 'Enreg & frappe auto est déjà *DÉSACTIVÉ*.',
        alreadySetTitle: 'DÉJÀ DÉFINI', alreadyAddedTitle: 'DÉJÀ DANS LA LISTE', alreadyInListTip: 'Ce numéro est déjà enregistré.',
        notInListTitle: 'ABSENT DE LA LISTE', nothingToRemoveTip: 'Numéro introuvable dans la liste.',
        alreadyEmptyTitle: 'DÉJÀ VIDE', listEmptyTip: 'La liste est déjà vide.',
        missingNumTitle: 'NUMÉRO MANQUANT', missingNumLine: 'Indiquez au moins 1 numéro avec indicatif.',
    },
    de: {
        cmdName: 'autoaufnahmetippen', cmdOn: 'an', cmdOff: 'aus', cmdDuration: 'dauer', cmdInfinite: 'unendlich',
        cmdAll: 'alle', cmdGroups: 'gruppen', cmdUnlockedGroups: 'entsperrtegruppen', cmdLockedGroups: 'gesperrtegruppen', cmdDms: 'direkt',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'hinzufügen', cmdRemove: 'entfernen', cmdClear: 'leeren', cmdList: 'liste', cmdStatus: 'status',
        numsHint: '<nummern>', numHint: '<nummer>', settingsTitle: 'AUTO-AUFNAHME & TIPPEN EINSTELLUNGEN', cmdsTitle: 'AUTO-AUFNAHME & TIPPEN BEFEHLE',
        status: 'Status', duration: 'Dauer', infinite: 'Unendlich', allChats: 'Alle Chats', groups: 'Gruppen',
        unlockedGroups: 'Entsperrte Gruppen', lockedGroups: 'Gesperrte Gruppen', dms: 'Direkt', filter: 'Filter',
        sessions: 'Aktive Sitzungen', inc: 'Einschließen', exc: 'Ausschließen', include: 'Einschließen', exclude: 'Ausschließen', none: 'Keine',
        on: 'Ein', off: 'Aus', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'BEREITS AKTIVIERT', alreadyEnabledLine: 'Auto-Aufnahme & Tippen ist bereits *AN*.',
        alreadyDisabledTitle: 'BEREITS DEAKTIVIERT', alreadyDisabledLine: 'Auto-Aufnahme & Tippen ist bereits *AUS*.',
        alreadySetTitle: 'BEREITS GESETZT', alreadyAddedTitle: 'BEREITS IN LISTE', alreadyInListTip: 'Nummer ist bereits gespeichert.',
        notInListTitle: 'NICHT IN LISTE', nothingToRemoveTip: 'Nummer nicht in der Liste gefunden.',
        alreadyEmptyTitle: 'BEREITS LEER', listEmptyTip: 'Liste ist bereits leer.',
        missingNumTitle: 'NUMMER FEHLT', missingNumLine: 'Mindestens 1 Nummer mit Ländervorwahl angeben.',
    },
    ar: {
        cmdName: 'تسجيل_وكتابة_تلقائي', cmdOn: 'تشغيل', cmdOff: 'إيقاف', cmdDuration: 'المدة', cmdInfinite: 'لانهائي',
        cmdAll: 'الكل', cmdGroups: 'المجموعات', cmdUnlockedGroups: 'المجموعات_غير_المغلقة', cmdLockedGroups: 'المجموعات_المغلقة', cmdDms: 'الخاص',
        cmdInc: 'تضمين', cmdExc: 'استبعاد', cmdAdd: 'إضافة', cmdRemove: 'حذف', cmdClear: 'مسح', cmdList: 'قائمة', cmdStatus: 'الحالة',
        numsHint: '<أرقام>', numHint: '<رقم>', settingsTitle: 'إعدادات التسجيل والكتابة التلقائية', cmdsTitle: 'أوامر التسجيل والكتابة التلقائية',
        status: 'الحالة', duration: 'المدة', infinite: 'لانهائي', allChats: 'كل المحادثات', groups: 'المجموعات',
        unlockedGroups: 'المجموعات غير المغلقة', lockedGroups: 'المجموعات المغلقة', dms: 'الخاص', filter: 'الفلتر',
        sessions: 'الجلسات النشطة', inc: 'تضمين', exc: 'استبعاد', include: 'تضمين', exclude: 'استبعاد', none: 'لا يوجد',
        on: 'مفعل', off: 'معطل', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'مفعل مسبقا', alreadyEnabledLine: 'التسجيل والكتابة التلقائية *مفعل* بالفعل.',
        alreadyDisabledTitle: 'معطل مسبقا', alreadyDisabledLine: 'التسجيل والكتابة التلقائية *معطل* بالفعل.',
        alreadySetTitle: 'محدد مسبقا', alreadyAddedTitle: 'موجود في القائمة', alreadyInListTip: 'الرقم محفوظ مسبقاً في القائمة.',
        notInListTitle: 'غير موجود', nothingToRemoveTip: 'الرقم غير موجود في القائمة.',
        alreadyEmptyTitle: 'فارغ مسبقا', listEmptyTip: 'القائمة فارغة بالفعل.',
        missingNumTitle: 'الرقم مفقود', missingNumLine: 'أدخل رقماً واحداً على الأقل مع رمز الدولة.',
    },
    zh: {
        cmdName: '自动录音输入', cmdOn: '开启', cmdOff: '关闭', cmdDuration: '时长', cmdInfinite: '无限',
        cmdAll: '全部', cmdGroups: '群聊', cmdUnlockedGroups: '未锁群', cmdLockedGroups: '锁定群', cmdDms: '私聊',
        cmdInc: '包含', cmdExc: '排除', cmdAdd: '添加', cmdRemove: '移除', cmdClear: '清空', cmdList: '列表', cmdStatus: '状态',
        numsHint: '<号码>', numHint: '<号码>', settingsTitle: '自动录音与输入设置', cmdsTitle: '自动录音与输入命令',
        status: '状态', duration: '时长', infinite: '无限', allChats: '所有聊天', groups: '群聊',
        unlockedGroups: '未锁群', lockedGroups: '锁定群', dms: '私聊', filter: '过滤',
        sessions: '活动会话', inc: '包含', exc: '排除', include: '包含', exclude: '排除', none: '无',
        on: '开启', off: '关闭', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: '已开启', alreadyEnabledLine: '自动录音与输入已*开启*。',
        alreadyDisabledTitle: '已关闭', alreadyDisabledLine: '自动录音与输入已*关闭*。',
        alreadySetTitle: '已设置', alreadyAddedTitle: '已在列表中', alreadyInListTip: '该号码已在列表中。',
        notInListTitle: '不在列表中', nothingToRemoveTip: '列表中未找到该号码。',
        alreadyEmptyTitle: '已为空', listEmptyTip: '列表已经为空。',
        missingNumTitle: '缺少号码', missingNumLine: '请至少输入 1 个带国家区号的号码。',
    },
    hi: {
        cmdName: 'ऑटोरिकॉर्डटाइप', cmdOn: 'चालू', cmdOff: 'बंद', cmdDuration: 'अवधि', cmdInfinite: 'अनंत',
        cmdAll: 'सभी', cmdGroups: 'ग्रुप्स', cmdUnlockedGroups: 'अनलॉक्डग्रुप', cmdLockedGroups: 'लॉक्डग्रुप', cmdDms: 'डीएम',
        cmdInc: 'शामिल', cmdExc: 'बाहर', cmdAdd: 'जोड़ें', cmdRemove: 'हटाएं', cmdClear: 'साफ़', cmdList: 'सूची', cmdStatus: 'स्थिति',
        numsHint: '<नंबर>', numHint: '<नंबर>', settingsTitle: 'ऑटो-रिकॉर्ड व टाइपिंग सेटिंग्स', cmdsTitle: 'ऑटो-रिकॉर्ड व टाइपिंग कमांड्स',
        status: 'स्थिति', duration: 'अवधि', infinite: 'अनंत', allChats: 'सभी चैट्स', groups: 'ग्रुप्स',
        unlockedGroups: 'अनलॉक्ड ग्रुप', lockedGroups: 'लॉक्ड ग्रुप', dms: 'डीएम', filter: 'फ़िल्टर',
        sessions: 'सक्रिय सत्र', inc: 'शामिल', exc: 'बाहर', include: 'शामिल', exclude: 'बाहर', none: 'कोई नहीं',
        on: 'चालू', off: 'बंद', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'पहले से चालू', alreadyEnabledLine: 'ऑटो-रिकॉर्ड व टाइपिंग पहले से *चालू* है।',
        alreadyDisabledTitle: 'पहले से बंद', alreadyDisabledLine: 'ऑटो-रिकॉर्ड व टाइपिंग पहले से *बंद* है।',
        alreadySetTitle: 'पहले से सेट', alreadyAddedTitle: 'सूची में पहले से है', alreadyInListTip: 'नंबर पहले से सूची में मौजूद है।',
        notInListTitle: 'सूची में नहीं है', nothingToRemoveTip: 'नंबर सूची में नहीं मिला।',
        alreadyEmptyTitle: 'पहले से खाली', listEmptyTip: 'सूची पहले से खाली है।',
        missingNumTitle: 'नंबर गायब है', missingNumLine: 'देश कोड के साथ कम से कम 1 नंबर दें।',
    },
    es: {
        cmdName: 'autograbacionescritura', cmdOn: 'activar', cmdOff: 'desactivar', cmdDuration: 'duracion', cmdInfinite: 'infinito',
        cmdAll: 'todos', cmdGroups: 'grupos', cmdUnlockedGroups: 'gruposdesbloqueados', cmdLockedGroups: 'gruposbloqueados', cmdDms: 'privados',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'agregar', cmdRemove: 'quitar', cmdClear: 'limpiar', cmdList: 'lista', cmdStatus: 'estado',
        numsHint: '<números>', numHint: '<número>', settingsTitle: 'AJUSTES DE AUTOGRABACIÓN Y ESCRITURA', cmdsTitle: 'COMANDOS DE AUTOGRABACIÓN Y ESCRITURA',
        status: 'Estado', duration: 'Duración', infinite: 'Infinito', allChats: 'Todos los chats', groups: 'Grupos',
        unlockedGroups: 'Grupos desbloqueados', lockedGroups: 'Grupos bloqueados', dms: 'Privados', filter: 'Filtro',
        sessions: 'Sesiones activas', inc: 'Incluir', exc: 'Excluir', include: 'Incluir', exclude: 'Excluir', none: 'Ninguno',
        on: 'Activado', off: 'Desactivado', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'YA ACTIVADO', alreadyEnabledLine: 'Autograbación y escritura ya está *ACTIVADO*.',
        alreadyDisabledTitle: 'YA DESACTIVADO', alreadyDisabledLine: 'Autograbación y escritura ya está *DESACTIVADO*.',
        alreadySetTitle: 'YA CONFIGURADO', alreadyAddedTitle: 'YA EN LA LISTA', alreadyInListTip: 'El número ya está guardado.',
        notInListTitle: 'NO ESTÁ EN LA LISTA', nothingToRemoveTip: 'El número no estaba en la lista.',
        alreadyEmptyTitle: 'YA VACÍO', listEmptyTip: 'La lista ya está vacía.',
        missingNumTitle: 'FALTA NÚMERO', missingNumLine: 'Proporciona al menos 1 número con código de país.',
    },
    pt: {
        cmdName: 'autogravacaodigitacao', cmdOn: 'ativar', cmdOff: 'desativar', cmdDuration: 'duracao', cmdInfinite: 'infinito',
        cmdAll: 'todos', cmdGroups: 'grupos', cmdUnlockedGroups: 'gruposdesbloqueados', cmdLockedGroups: 'gruposbloqueados', cmdDms: 'privados',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'adicionar', cmdRemove: 'remover', cmdClear: 'limpar', cmdList: 'lista', cmdStatus: 'status',
        numsHint: '<números>', numHint: '<número>', settingsTitle: 'CONFIGURAÇÕES DE AUTOGRAVAÇÃO E DIGITAÇÃO', cmdsTitle: 'COMANDOS DE AUTOGRAVAÇÃO E DIGITAÇÃO',
        status: 'Status', duration: 'Duração', infinite: 'Infinito', allChats: 'Todos os chats', groups: 'Grupos',
        unlockedGroups: 'Grupos desbloqueados', lockedGroups: 'Grupos bloqueados', dms: 'Privados', filter: 'Filtro',
        sessions: 'Sessões ativas', inc: 'Incluir', exc: 'Excluir', include: 'Incluir', exclude: 'Excluir', none: 'Nenhum',
        on: 'Ativado', off: 'Desligado', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'JÁ ATIVADO', alreadyEnabledLine: 'Autogravação e digitação já está *ATIVADO*.',
        alreadyDisabledTitle: 'JÁ DESATIVADO', alreadyDisabledLine: 'Autogravação e digitação já está *DESATIVADO*.',
        alreadySetTitle: 'JÁ DEFINIDO', alreadyAddedTitle: 'JÁ NA LISTA', alreadyInListTip: 'O número já está salvo.',
        notInListTitle: 'NÃO ESTÁ NA LISTA', nothingToRemoveTip: 'Número não encontrado na lista.',
        alreadyEmptyTitle: 'JÁ VAZIO', listEmptyTip: 'A lista já está vazia.',
        missingNumTitle: 'NÚMERO AUSENTE', missingNumLine: 'Informe ao menos 1 número com código do país.',
    },
    ru: {
        cmdName: 'автозаписьпечать', cmdOn: 'вкл', cmdOff: 'выкл', cmdDuration: 'длительность', cmdInfinite: 'бесконечно',
        cmdAll: 'все', cmdGroups: 'группы', cmdUnlockedGroups: 'разблокированныегруппы', cmdLockedGroups: 'заблокированныегруппы', cmdDms: 'личные',
        cmdInc: 'вкл', cmdExc: 'искл', cmdAdd: 'добавить', cmdRemove: 'удалить', cmdClear: 'очистить', cmdList: 'список', cmdStatus: 'статус',
        numsHint: '<номера>', numHint: '<номер>', settingsTitle: 'НАСТРОЙКИ АВТОЗАПИСИ И ПЕЧАТИ', cmdsTitle: 'КОМАНДЫ АВТОЗАПИСИ И ПЕЧАТИ',
        status: 'Статус', duration: 'Длительность', infinite: 'Бесконечно', allChats: 'Все чаты', groups: 'Группы',
        unlockedGroups: 'Разблокированные группы', lockedGroups: 'Заблокированные группы', dms: 'Личные', filter: 'Фильтр',
        sessions: 'Активные сессии', inc: 'Включить', exc: 'Исключить', include: 'Включить', exclude: 'Исключить', none: 'Нет',
        on: 'Вкл', off: 'Выкл', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'УЖЕ ВКЛЮЧЕНО', alreadyEnabledLine: 'Автозапись и печать уже *ВКЛ*.',
        alreadyDisabledTitle: 'УЖЕ ВЫКЛЮЧЕНО', alreadyDisabledLine: 'Автозапись и печать уже *ВЫКЛ*.',
        alreadySetTitle: 'УЖЕ ЗАДАНО', alreadyAddedTitle: 'УЖЕ В СПИСКЕ', alreadyInListTip: 'Номер уже сохранён в списке.',
        notInListTitle: 'НЕТ В СПИСКЕ', nothingToRemoveTip: 'Номер не найден в списке.',
        alreadyEmptyTitle: 'УЖЕ ПУСТО', listEmptyTip: 'Список уже пуст.',
        missingNumTitle: 'НУЖЕН НОМЕР', missingNumLine: 'Укажите хотя бы 1 номер с кодом страны.',
    },
    ur: {
        cmdName: 'آٹو_ریکارڈنگ_ٹائپنگ', cmdOn: 'آن', cmdOff: 'آف', cmdDuration: 'دورانیہ', cmdInfinite: 'لامحدود',
        cmdAll: 'سب', cmdGroups: 'گروپس', cmdUnlockedGroups: 'ان_لاک_گروپس', cmdLockedGroups: 'مقفل_گروپس', cmdDms: 'نجی',
        cmdInc: 'شامل', cmdExc: 'خارج', cmdAdd: 'شامل_کریں', cmdRemove: 'ہٹائیں', cmdClear: 'صاف', cmdList: 'فہرست', cmdStatus: 'حالت',
        numsHint: '<نمبرز>', numHint: '<نمبر>', settingsTitle: 'آٹو ریکارڈنگ و ٹائپنگ سیٹنگز', cmdsTitle: 'آٹو ریکارڈنگ و ٹائپنگ کمانڈز',
        status: 'حالت', duration: 'دورانیہ', infinite: 'لامحدود', allChats: 'تمام چیٹس', groups: 'گروپس',
        unlockedGroups: 'ان لاک گروپس', lockedGroups: 'مقفل گروپس', dms: 'نجی', filter: 'فلٹر',
        sessions: 'فعال سیشنز', inc: 'شامل', exc: 'خارج', include: 'شامل', exclude: 'خارج', none: 'کوئی نہیں',
        on: 'آن', off: 'آف', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'پہلے سے آن ہے', alreadyEnabledLine: 'آٹو ریکارڈنگ و ٹائپنگ پہلے سے *آن* ہے۔',
        alreadyDisabledTitle: 'پہلے سے آف ہے', alreadyDisabledLine: 'آٹو ریکارڈنگ و ٹائپنگ پہلے سے *آف* ہے۔',
        alreadySetTitle: 'پہلے سے سیٹ ہے', alreadyAddedTitle: 'فہرست میں موجود ہے', alreadyInListTip: 'نمبر پہلے سے فہرست میں ہے۔',
        notInListTitle: 'فہرست میں نہیں', nothingToRemoveTip: 'نمبر فہرست میں نہیں ملا۔',
        alreadyEmptyTitle: 'پہلے سے خالی ہے', listEmptyTip: 'فہرست پہلے سے خالی ہے۔',
        missingNumTitle: 'نمبر درکار ہے', missingNumLine: 'کنٹری کوڈ کے ساتھ کم از کم 1 نمبر لکھیں۔',
    },
    bn: {
        cmdName: 'অটোরেকর্ডটাইপ', cmdOn: 'চালু', cmdOff: 'বন্ধ', cmdDuration: 'সময়কাল', cmdInfinite: 'অসীম',
        cmdAll: 'সব', cmdGroups: 'গ্রুপ', cmdUnlockedGroups: 'আনলকডগ্রুপ', cmdLockedGroups: 'লকডগ্রুপ', cmdDms: 'ব্যক্তিগত',
        cmdInc: 'অন্তর্ভুক্ত', cmdExc: 'বাদ', cmdAdd: 'যোগ', cmdRemove: 'সরান', cmdClear: 'মুছুন', cmdList: 'তালিকা', cmdStatus: 'অবস্থা',
        numsHint: '<নম্বর>', numHint: '<নম্বর>', settingsTitle: 'অটো-রেকর্ড ও টাইপিং সেটিংস', cmdsTitle: 'অটো-রেকর্ড ও টাইপিং কমান্ড',
        status: 'অবস্থা', duration: 'সময়কাল', infinite: 'অসীম', allChats: 'সব চ্যাট', groups: 'গ্রুপ',
        unlockedGroups: 'আনলকড গ্রুপ', lockedGroups: 'লকড গ্রুপ', dms: 'ব্যক্তিগত', filter: 'ফিল্টার',
        sessions: 'সক্রিয় সেশন', inc: 'অন্তর্ভুক্ত', exc: 'বাদ', include: 'অন্তর্ভুক্ত', exclude: 'বাদ', none: 'নেই',
        on: 'চালু', off: 'বন্ধ', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ইতিমধ্যে চালু', alreadyEnabledLine: 'অটো-রেকর্ড ও টাইপিং ইতিমধ্যে *চালু*।',
        alreadyDisabledTitle: 'ইতিমধ্যে বন্ধ', alreadyDisabledLine: 'অটো-রেকর্ড ও টাইপিং ইতিমধ্যে *বন্ধ*।',
        alreadySetTitle: 'ইতিমধ্যে সেট', alreadyAddedTitle: 'তালিকায় আছে', alreadyInListTip: 'নম্বরটি আগে থেকেই তালিকায় রয়েছে।',
        notInListTitle: 'তালিকায় নেই', nothingToRemoveTip: 'নম্বরটি তালিকায় পাওয়া যায়নি।',
        alreadyEmptyTitle: 'ইতিমধ্যে খালি', listEmptyTip: 'তালিকা ইতিমধ্যেই খালি।',
        missingNumTitle: 'নম্বর নেই', missingNumLine: 'কান্ট্রি কোডসহ অন্তত ১টি নম্বর দিন।',
    },
    pcm: {
        cmdName: 'autorecordtype', cmdOn: 'on', cmdOff: 'off', cmdDuration: 'duration', cmdInfinite: 'infinite',
        cmdAll: 'all', cmdGroups: 'groups', cmdUnlockedGroups: 'unlockedgroups', cmdLockedGroups: 'lockedgroups', cmdDms: 'dms',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'add', cmdRemove: 'remove', cmdClear: 'clear', cmdList: 'list', cmdStatus: 'status',
        numsHint: '<numbers>', numHint: '<number>', settingsTitle: 'AUTO-RECORD & TYPE SETTINGS', cmdsTitle: 'AUTO-RECORD & TYPE CMDS',
        status: 'Status', duration: 'Duration', infinite: 'Infinite', allChats: 'All Chats', groups: 'Groups',
        unlockedGroups: 'Unlocked Groups', lockedGroups: 'Locked Groups', dms: 'DMs', filter: 'Filter',
        sessions: 'Active Sessions', inc: 'Include', exc: 'Exclude', include: 'Include', exclude: 'Exclude', none: 'None',
        on: 'On', off: 'Off', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'E DON ON BEFORE', alreadyEnabledLine: 'Autorecordtype don *ON* before.',
        alreadyDisabledTitle: 'E DON OFF BEFORE', alreadyDisabledLine: 'Autorecordtype don *OFF* before.',
        alreadySetTitle: 'E DON DEY SO', alreadyAddedTitle: 'E DEY LIST BEFORE', alreadyInListTip: 'Number don dey inside list before.',
        notInListTitle: 'NO DEY LIST', nothingToRemoveTip: 'We no see dat number for list.',
        alreadyEmptyTitle: 'E DON EMPTY', listEmptyTip: 'List don empty before.',
        missingNumTitle: 'NO NUMBER', missingNumLine: 'Put at least 1 number with country code.',
    },
    it: {
        cmdName: 'autoregistrazionedigitazione', cmdOn: 'attiva', cmdOff: 'disattiva', cmdDuration: 'durata', cmdInfinite: 'infinito',
        cmdAll: 'tutti', cmdGroups: 'gruppi', cmdUnlockedGroups: 'gruppisbloccati', cmdLockedGroups: 'gruppibloccati', cmdDms: 'privati',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'aggiungi', cmdRemove: 'rimuovi', cmdClear: 'svuota', cmdList: 'lista', cmdStatus: 'stato',
        numsHint: '<numeri>', numHint: '<numero>', settingsTitle: 'IMPOSTAZIONI AUTOREGISTRAZIONE & DIGITAZIONE', cmdsTitle: 'CMDS AUTOREGISTRAZIONE & DIGITAZIONE',
        status: 'Stato', duration: 'Durata', infinite: 'Infinito', allChats: 'Tutte le chat', groups: 'Gruppi',
        unlockedGroups: 'Gruppi sbloccati', lockedGroups: 'Gruppi bloccati', dms: 'Privati', filter: 'Filtro',
        sessions: 'Sessioni attive', inc: 'Includi', exc: 'Escludi', include: 'Includi', exclude: 'Escludi', none: 'Nessuno',
        on: 'Attivo', off: 'Spento', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'GIÀ ATTIVO', alreadyEnabledLine: 'Autoregistrazione & digitazione è già *ATTIVO*.',
        alreadyDisabledTitle: 'GIÀ SPENTO', alreadyDisabledLine: 'Autoregistrazione & digitazione è già *SPENTO*.',
        alreadySetTitle: 'GIÀ IMPOSTATO', alreadyAddedTitle: 'GIÀ IN LISTA', alreadyInListTip: 'Il numero è già salvato nella lista.',
        notInListTitle: 'NON IN LISTA', nothingToRemoveTip: 'Numero non trovato nella lista.',
        alreadyEmptyTitle: 'GIÀ VUOTO', listEmptyTip: 'La lista è già vuota.',
        missingNumTitle: 'NUMERO MANCANTE', missingNumLine: 'Inserisci almeno 1 numero con prefisso.',
    },
    id: {
        cmdName: 'perekamketikotomatis', cmdOn: 'aktif', cmdOff: 'mati', cmdDuration: 'durasi', cmdInfinite: 'tanpabatas',
        cmdAll: 'semua', cmdGroups: 'grup', cmdUnlockedGroups: 'grupterbuka', cmdLockedGroups: 'grupterkunci', cmdDms: 'pribadi',
        cmdInc: 'inc', cmdExc: 'exc', cmdAdd: 'tambah', cmdRemove: 'hapus', cmdClear: 'bersihkan', cmdList: 'daftar', cmdStatus: 'status',
        numsHint: '<nomor>', numHint: '<nomor>', settingsTitle: 'PENGATURAN PEREKAM & KETIK OTOMATIS', cmdsTitle: 'PERINTAH PEREKAM & KETIK OTOMATIS',
        status: 'Status', duration: 'Durasi', infinite: 'Tanpa batas', allChats: 'Semua chat', groups: 'Grup',
        unlockedGroups: 'Grup Terbuka', lockedGroups: 'Grup Terkunci', dms: 'Pribadi', filter: 'Filter',
        sessions: 'Sesi aktif', inc: 'Sertakan', exc: 'Kecualikan', include: 'Sertakan', exclude: 'Kecualikan', none: 'Tidak ada',
        on: 'Aktif', off: 'Nonaktif', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'SUDAH AKTIF', alreadyEnabledLine: 'Perekam & ketik otomatis sudah *AKTIF*.',
        alreadyDisabledTitle: 'SUDAH NONAKTIF', alreadyDisabledLine: 'Perekam & ketik otomatis sudah *NONAKTIF*.',
        alreadySetTitle: 'SUDAH DIATUR', alreadyAddedTitle: 'SUDAH DI DAFTAR', alreadyInListTip: 'Nomor sudah tersimpan di daftar.',
        notInListTitle: 'TIDAK DI DAFTAR', nothingToRemoveTip: 'Nomor tidak ditemukan di daftar.',
        alreadyEmptyTitle: 'SUDAH KOSONG', listEmptyTip: 'Daftar sudah kosong.',
        missingNumTitle: 'NOMOR KOSONG', missingNumLine: 'Masukkan minimal 1 nomor dengan kode negara.',
    },
    ja: {
        cmdName: '自動録音入力', cmdOn: 'オン', cmdOff: 'オフ', cmdDuration: '時間', cmdInfinite: '無限',
        cmdAll: 'すべて', cmdGroups: 'グループ', cmdUnlockedGroups: '解除グループ', cmdLockedGroups: 'ロックグループ', cmdDms: '個人',
        cmdInc: '含む', cmdExc: '除外', cmdAdd: '追加', cmdRemove: '削除', cmdClear: 'クリア', cmdList: '一覧', cmdStatus: '状態',
        numsHint: '<番号>', numHint: '<番号>', settingsTitle: '自動録音＆入力設定', cmdsTitle: '自動録音＆入力コマンド',
        status: '状態', duration: '時間', infinite: '無限', allChats: 'すべてのチャット', groups: 'グループ',
        unlockedGroups: '解除グループ', lockedGroups: 'ロックグループ', dms: '個人', filter: 'フィルター',
        sessions: 'アクティブセッション', inc: '含む', exc: '除外', include: '含む', exclude: '除外', none: 'なし',
        on: 'オン', off: 'オフ', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'すでにオンです', alreadyEnabledLine: '自動録音＆入力はすでに*オン*。',
        alreadyDisabledTitle: 'すでにオフです', alreadyDisabledLine: '自動録音＆入力はすでに*オフ*。',
        alreadySetTitle: 'すでに設定済み', alreadyAddedTitle: 'リストに追加済み', alreadyInListTip: '番号はすでにリストにあります。',
        notInListTitle: 'リストにありません', nothingToRemoveTip: '番号がリストに見つかりません。',
        alreadyEmptyTitle: 'すでに空です', listEmptyTip: 'リストはすでに空です。',
        missingNumTitle: '番号が必要です', missingNumLine: '国番号付きの番号を1件以上入力してください。',
    },
    sw: {
        cmdName: 'kurekodiandikaoto', cmdOn: 'washa', cmdOff: 'zima', cmdDuration: 'muda', cmdInfinite: 'isiyo_mwisho',
        cmdAll: 'zote', cmdGroups: 'vikundi', cmdUnlockedGroups: 'vikundiwazi', cmdLockedGroups: 'vikundifungwa', cmdDms: 'binafsi',
        cmdInc: 'jum', cmdExc: 'ond', cmdAdd: 'ongeza', cmdRemove: 'futa', cmdClear: 'futa_zote', cmdList: 'orodha', cmdStatus: 'hali',
        numsHint: '<namba>', numHint: '<namba>', settingsTitle: 'MIPANGILIO YA KUREKODI & KUANDIKA OTO', cmdsTitle: 'AMRI ZA KUREKODI & KUANDIKA OTO',
        status: 'Hali', duration: 'Muda', infinite: 'Isiyo na mwisho', allChats: 'Gumzo Zote', groups: 'Vikundi',
        unlockedGroups: 'Vikundi Wazi', lockedGroups: 'Vikundi Fungwa', dms: 'Binafsi', filter: 'Kichujio',
        sessions: 'Vipindi Hai', inc: 'Jumuisha', exc: 'Ondoa', include: 'Jumuisha', exclude: 'Ondoa', none: 'Hakuna',
        on: 'Washa', off: 'Zima', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'IMESHAWASHWA', alreadyEnabledLine: 'Kurekodi & kuandika oto kumeshawashwa.',
        alreadyDisabledTitle: 'IMESHAZIMWA', alreadyDisabledLine: 'Kurekodi & kuandika oto kumeshazimwa.',
        alreadySetTitle: 'IMESHAWEKWA', alreadyAddedTitle: 'TAYARI IPO ORODHANI', alreadyInListTip: 'Namba tayari ipo kwenye orodha.',
        notInListTitle: 'HAIPO ORODHANI', nothingToRemoveTip: 'Namba haikupatikana kwenye orodha.',
        alreadyEmptyTitle: 'TAYARI TUPU', listEmptyTip: 'Orodha tayari ni tupu.',
        missingNumTitle: 'NAMBA INAHITAJIKA', missingNumLine: 'Weka angalau namba 1 yenye msimbo wa nchi.',
    },
    tr: {
        cmdName: 'otokaydetve Yaz', cmdOn: 'aç', cmdOff: 'kapat', cmdDuration: 'süre', cmdInfinite: 'sınırsız',
        cmdAll: 'tümü', cmdGroups: 'gruplar', cmdUnlockedGroups: 'kilitsizgruplar', cmdLockedGroups: 'kilitligruplar', cmdDms: 'özel',
        cmdInc: 'dahil', cmdExc: 'hariç', cmdAdd: 'ekle', cmdRemove: 'sil', cmdClear: 'temizle', cmdList: 'liste', cmdStatus: 'durum',
        numsHint: '<numaralar>', numHint: '<numara>', settingsTitle: 'OTO KAYIT VE YAZMA AYARLARI', cmdsTitle: 'OTO KAYIT VE YAZMA KOMUTLARI',
        status: 'Durum', duration: 'Süre', infinite: 'Sınırsız', allChats: 'Tüm Sohbetler', groups: 'Gruplar',
        unlockedGroups: 'Kilitsiz Gruplar', lockedGroups: 'Kilitli Gruplar', dms: 'Özel', filter: 'Filtre',
        sessions: 'Aktif Oturumlar', inc: 'Dahil', exc: 'Hariç', include: 'Dahil', exclude: 'Hariç', none: 'Yok',
        on: 'Açık', off: 'Kapalı', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ZATEN AÇIK', alreadyEnabledLine: 'Oto kayıt ve yazma zaten *AÇIK*.',
        alreadyDisabledTitle: 'ZATEN KAPALI', alreadyDisabledLine: 'Oto kayıt ve yazma zaten *KAPALI*.',
        alreadySetTitle: 'ZATEN AYARLI', alreadyAddedTitle: 'ZATEN LİSTEDE', alreadyInListTip: 'Numara zaten listede kayıtlı.',
        notInListTitle: 'LİSTEDE YOK', nothingToRemoveTip: 'Numara listede bulunamadı.',
        alreadyEmptyTitle: 'ZATEN BOŞ', listEmptyTip: 'Liste zaten boş.',
        missingNumTitle: 'NUMARA EKSİK', missingNumLine: 'Ülke koduyla en az 1 numara girin.',
    },
    ko: {
        cmdName: '자동녹음입력', cmdOn: '켬', cmdOff: '끔', cmdDuration: '시간', cmdInfinite: '무제한',
        cmdAll: '전체', cmdGroups: '그룹', cmdUnlockedGroups: '열린그룹', cmdLockedGroups: '잠금그룹', cmdDms: '개인',
        cmdInc: '포함', cmdExc: '제외', cmdAdd: '추가', cmdRemove: '제거', cmdClear: '비우기', cmdList: '목록', cmdStatus: '상태',
        numsHint: '<번호>', numHint: '<번호>', settingsTitle: '자동녹음 및 입력 설정', cmdsTitle: '자동녹음 및 입력 명령어',
        status: '상태', duration: '시간', infinite: '무제한', allChats: '전체 채팅', groups: '그룹',
        unlockedGroups: '열린 그룹', lockedGroups: '잠금 그룹', dms: '개인', filter: '필터',
        sessions: '활성 세션', inc: '포함', exc: '제외', include: '포함', exclude: '제외', none: '없음',
        on: '켜짐', off: '꺼짐', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: '이미 켜짐', alreadyEnabledLine: '자동녹음 및 입력이 이미 *켜짐* 상태입니다.',
        alreadyDisabledTitle: '이미 꺼짐', alreadyDisabledLine: '자동녹음 및 입력이 이미 *꺼짐* 상태입니다.',
        alreadySetTitle: '이미 설정됨', alreadyAddedTitle: '이미 목록에 있음', alreadyInListTip: '번호가 이미 목록에 저장되어 있습니다.',
        notInListTitle: '목록에 없음', nothingToRemoveTip: '목록에서 번호를 찾을 수 없습니다.',
        alreadyEmptyTitle: '이미 비어있음', listEmptyTip: '목록이 이미 비어 있습니다.',
        missingNumTitle: '번호 누락', missingNumLine: '국가코드를 포함한 번호를 1개 이상 입력하세요.',
    },
    vi: {
        cmdName: 'tựđộngghiâmgõ', cmdOn: 'bật', cmdOff: 'tắt', cmdDuration: 'thờigian', cmdInfinite: 'vôhạn',
        cmdAll: 'tấtcả', cmdGroups: 'nhóm', cmdUnlockedGroups: 'nhómmởkhóa', cmdLockedGroups: 'nhómkhóa', cmdDms: 'riêng',
        cmdInc: 'gồm', cmdExc: 'trừ', cmdAdd: 'thêm', cmdRemove: 'xóa', cmdClear: 'dọn', cmdList: 'danhsách', cmdStatus: 'trạngthái',
        numsHint: '<số>', numHint: '<số>', settingsTitle: 'CÀI ĐẶT TỰ ĐỘNG GHI ÂM & GÕ', cmdsTitle: 'LỆNH TỰ ĐỘNG GHI ÂM & GÕ',
        status: 'Trạng thái', duration: 'Thời gian', infinite: 'Vô hạn', allChats: 'Mọi trò chuyện', groups: 'Nhóm',
        unlockedGroups: 'Nhóm mở khóa', lockedGroups: 'Nhóm khóa', dms: 'Riêng', filter: 'Bộ lọc',
        sessions: 'Phiên hoạt động', inc: 'Bao gồm', exc: 'Loại trừ', include: 'Bao gồm', exclude: 'Loại trừ', none: 'Không có',
        on: 'Bật', off: 'Tắt', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ĐÃ BẬT SẴN', alreadyEnabledLine: 'Tự động ghi âm & gõ đã *BẬT*.',
        alreadyDisabledTitle: 'ĐÃ TẮT SẴN', alreadyDisabledLine: 'Tự động ghi âm & gõ đã *TẮT*.',
        alreadySetTitle: 'ĐÃ CÀI ĐẶT', alreadyAddedTitle: 'ĐÃ CÓ TRONG DANH SÁCH', alreadyInListTip: 'Số này đã có trong danh sách.',
        notInListTitle: 'KHÔNG CÓ TRONG DANH SÁCH', nothingToRemoveTip: 'Không tìm thấy số trong danh sách.',
        alreadyEmptyTitle: 'ĐÃ TRỐNG', listEmptyTip: 'Danh sách đã trống.',
        missingNumTitle: 'THIẾU SỐ', missingNumLine: 'Nhập ít nhất 1 số kèm mã quốc gia.',
    },
    ta: {
        cmdName: 'தானியங்கிபதிவுதட்டச்சு', cmdOn: 'ஆன்', cmdOff: 'ஆஃப்', cmdDuration: 'காலம்', cmdInfinite: 'முடிவில்லாதது',
        cmdAll: 'அனைத்தும்', cmdGroups: 'குழுக்கள்', cmdUnlockedGroups: 'திறக்கப்பட்டகுழுக்கள்', cmdLockedGroups: 'பூட்டப்பட்டகுழுக்கள்', cmdDms: 'தனிப்பட்டவை',
        cmdInc: 'சேர்', cmdExc: 'நீக்கு', cmdAdd: 'கூட்டு', cmdRemove: 'அழி', cmdClear: 'காலியாக்கு', cmdList: 'பட்டியல்', cmdStatus: 'நிலை',
        numsHint: '<எண்கள்>', numHint: '<எண்>', settingsTitle: 'தானியங்கி பதிவு & தட்டச்சு அமைப்புகள்', cmdsTitle: 'தானியங்கி பதிவு & தட்டச்சு கட்டளைகள்',
        status: 'நிலை', duration: 'காலம்', infinite: 'முடிவில்லாதது', allChats: 'எல்லா அரட்டைகள்', groups: 'குழுக்கள்',
        unlockedGroups: 'திறக்கப்பட்ட குழுக்கள்', lockedGroups: 'பூட்டப்பட்ட குழுக்கள்', dms: 'தனிப்பட்டவை', filter: 'வடிகட்டி',
        sessions: 'செயலில் உள்ள அமர்வுகள்', inc: 'சேர்', exc: 'நீக்கு', include: 'சேர்', exclude: 'நீக்கு', none: 'ஏதுமில்லை',
        on: 'ஆன்', off: 'ஆஃப்', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ஏற்கனவே ஆன்', alreadyEnabledLine: 'தானியங்கி பதிவு & தட்டச்சு ஏற்கனவே *ஆன்* உள்ளது.',
        alreadyDisabledTitle: 'ஏற்கனவே ஆஃப்', alreadyDisabledLine: 'தானியங்கி பதிவு & தட்டச்சு ஏற்கனவே *ஆஃப்* உள்ளது.',
        alreadySetTitle: 'ஏற்கனவே அமைக்கப்பட்டது', alreadyAddedTitle: 'பட்டியலில் உள்ளது', alreadyInListTip: 'எண் ஏற்கனவே பட்டியலில் உள்ளது.',
        notInListTitle: 'பட்டியலில் இல்லை', nothingToRemoveTip: 'பட்டியலில் எண் கிடைக்கவில்லை.',
        alreadyEmptyTitle: 'ஏற்கனவே காலி', listEmptyTip: 'பட்டியல் ஏற்கனவே காலியாக உள்ளது.',
        missingNumTitle: 'எண் இல்லை', missingNumLine: 'நாட்டுக் குறியீட்டுடன் குறைந்தது 1 எண் தருக.',
    },
};

function getAutorecordtypeText(langCode, key) {
    const code = SUPPORTED_LANGUAGES[langCode] ? langCode : 'en';
    return AUTORECORDTYPE_I18N[code]?.[key] || AUTORECORDTYPE_I18N.en[key] || key;
}

function getAllAutorecordtypeCommandNames() {
    const names = new Set(['autorecordtype']);
    for (const entry of Object.values(AUTORECORDTYPE_I18N)) {
        if (entry?.cmdName) {
            const raw = String(entry.cmdName).toLowerCase().trim();
            names.add(raw);
            names.add(stripDiacritics(raw));
        }
    }
    return [...names];
}

function getLocalizedSubcommandMap(langCode = 'en') {
    const code = SUPPORTED_LANGUAGES[langCode] ? langCode : 'en';
    const d = AUTORECORDTYPE_I18N[code] || AUTORECORDTYPE_I18N.en;
    const en = AUTORECORDTYPE_I18N.en;
    const map = new Map();
    const reg = (canonical, tokens) => {
        for (const tok of tokens) {
            if (!tok) continue;
            const raw = String(tok).toLowerCase().trim();
            map.set(raw, canonical);
            map.set(stripDiacritics(raw), canonical);
        }
    };

    reg('on', [d.cmdOn, en.cmdOn, 'on', 'enable']);
    reg('off', [d.cmdOff, en.cmdOff, 'off', 'disable']);
    reg('duration', [d.cmdDuration, en.cmdDuration, 'duration', 'dur', 'time']);
    reg('infinite', [d.cmdInfinite, en.cmdInfinite, 'infinite', 'inf', 'forever', 'unlimited']);
    reg('all', [d.cmdAll, en.cmdAll, 'all']);
    reg('groups', [d.cmdGroups, en.cmdGroups, 'groups', 'group']);
    reg('unlockedgroups', [d.cmdUnlockedGroups, en.cmdUnlockedGroups, 'unlockedgroups', 'unlocked', 'opengroups', 'openedgroups', 'open']);
    reg('lockedgroups', [d.cmdLockedGroups, en.cmdLockedGroups, 'lockedgroups', 'locked']);
    reg('dms', [d.cmdDms, en.cmdDms, 'dms', 'dm', 'pm', 'private']);
    reg('include', [d.cmdInc, en.cmdInc, 'inc', 'include']);
    reg('exclude', [d.cmdExc, en.cmdExc, 'exc', 'exclude']);
    reg('add', [d.cmdAdd, en.cmdAdd, 'add']);
    reg('remove', [d.cmdRemove, en.cmdRemove, 'remove', 'rm', 'del', 'delete']);
    reg('clear', [d.cmdClear, en.cmdClear, 'clear']);
    reg('list', [d.cmdList, en.cmdList, 'list', 'show']);
    reg('status', [d.cmdStatus, en.cmdStatus, 'status']);

    for (const entry of Object.values(AUTORECORDTYPE_I18N)) {
        const pairs = [
            ['on', entry.cmdOn], ['off', entry.cmdOff], ['duration', entry.cmdDuration], ['infinite', entry.cmdInfinite],
            ['all', entry.cmdAll], ['groups', entry.cmdGroups], ['unlockedgroups', entry.cmdUnlockedGroups],
            ['lockedgroups', entry.cmdLockedGroups], ['dms', entry.cmdDms],
            ['include', entry.cmdInc], ['exclude', entry.cmdExc], ['add', entry.cmdAdd],
            ['remove', entry.cmdRemove], ['clear', entry.cmdClear], ['list', entry.cmdList], ['status', entry.cmdStatus],
        ];
        for (const [canonical, val] of pairs) {
            if (!val) continue;
            const raw = String(val).toLowerCase().trim();
            map.set(raw, canonical);
            map.set(stripDiacritics(raw), canonical);
        }
    }
    return map;
}

function resolveAutorecordtypeSubcommand(token, langCode = 'en') {
    const clean = String(token || '').toLowerCase().trim();
    if (!clean) return '';
    const map = getLocalizedSubcommandMap(langCode);
    return map.get(clean) || map.get(stripDiacritics(clean)) || clean;
}

module.exports = {
    SUPPORTED_LANGUAGES, RTL_LANGUAGES, isRtlLang, AUTORECORDTYPE_I18N,
    getAutorecordtypeText, getAllAutorecordtypeCommandNames, resolveAutorecordtypeSubcommand,
};
