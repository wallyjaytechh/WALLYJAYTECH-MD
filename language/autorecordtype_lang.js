const { SUPPORTED_LANGUAGES, RTL_LANGUAGES, isRtlLang } = require('./autoread_lang');
const stripDiacritics = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const AUTORECORDTYPE_I18N = {
    en: {
        cmdName: 'autorecordtype', cmdOn: 'on', cmdOff: 'off', cmdMode: 'mode', cmdDuration: 'duration', cmdInfinite: 'infinite',
        cmdAll: 'all', cmdGroups: 'groups', cmdDms: 'dms', cmdInc: 'inc', cmdExc: 'exc', cmdInclude: 'include', cmdExclude: 'exclude',
        cmdAdd: 'add', cmdRemove: 'remove', cmdClear: 'clear', cmdList: 'list', cmdStatus: 'status',
        numsHint: '<numbers>', numHint: '<number>',
        settingsTitle: 'AUTORECORDTYPE SETTINGS', cmdsTitle: 'AUTORECORDTYPE CMDS',
        status: 'Status', duration: 'Duration', infinite: 'Infinite', allChats: 'All Chats', groups: 'Groups', dms: 'DMs',
        filter: 'Filter', sessions: 'Sessions', include: 'Include', exclude: 'Exclude', inc: 'Inc', exc: 'Exc', none: 'None',
        on: 'On', off: 'Off', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ALREADY ENABLED', alreadyEnabledLine: 'Auto-Record-Type is already *ON*.',
        alreadyDisabledTitle: 'ALREADY DISABLED', alreadyDisabledLine: 'Auto-Record-Type is already *OFF*.',
        alreadySetTitle: 'ALREADY SET', alreadyAddedTitle: 'ALREADY ADDED', alreadyInListTip: 'Number already in list.',
        notInListTitle: 'NOT IN LIST', nothingToRemoveTip: 'Nothing to remove.',
        alreadyEmptyTitle: 'ALREADY EMPTY', listEmptyTip: 'List is already empty.',
        missingNumTitle: 'MISSING NUMBER', missingNumLine: 'Provide at least 1 number.',
    },
    ha: {
        cmdName: 'rikodi_rubutu', cmdOn: 'kunna', cmdOff: 'kashe', cmdMode: 'yanayi', cmdDuration: 'tsawon_lokaci', cmdInfinite: 'marar_iyaka',
        cmdAll: 'duk', cmdGroups: 'ƙungiyoyi', cmdDms: 'saƙo', cmdInc: 'haɗa', cmdExc: 'cire', cmdInclude: 'haɗawa', cmdExclude: 'cirewa',
        cmdAdd: 'ƙara', cmdRemove: 'cire', cmdClear: 'share', cmdList: 'jeri', cmdStatus: 'matsayi',
        numsHint: '<lambobi>', numHint: '<lamba>',
        settingsTitle: 'SAITIN RIKODI DA RUBUTU', cmdsTitle: 'UMARNIN RIKODI DA RUBUTU',
        status: 'Matsayi', duration: 'Tsawon Lokaci', infinite: 'Marar Iyaka', allChats: 'Duk Hira', groups: 'Ƙungiyoyi', dms: 'Saƙon Kai Tsaye',
        filter: 'Tacewa', sessions: 'Zama', include: 'Haɗawa', exclude: 'Cirewa', inc: 'Haɗa', exc: 'Cire', none: 'Babu',
        on: 'A kunne', off: 'A kashe', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'TUNI YANA A KUNNE', alreadyEnabledLine: 'Rikodi da rubutu sun riga sun *KUNNA*.',
        alreadyDisabledTitle: 'TUNI YA KASHE', alreadyDisabledLine: 'Rikodi da rubutu sun riga sun *KASHE*.',
        alreadySetTitle: 'TUN AN SAITA', alreadyAddedTitle: 'TUN AN ƘARA', alreadyInListTip: 'Lambar tana cikin jerin.',
        notInListTitle: 'BABU A JERI', nothingToRemoveTip: 'Babu abin cirewa.',
        alreadyEmptyTitle: 'TUN YANA FANKO', listEmptyTip: 'Jerin ya riga ya yi fanko.',
        missingNumTitle: 'BABU LAMBA', missingNumLine: 'Saka aƙalla lamba 1.',
    },
    yo: {
        cmdName: 'gbọ̀nsọ_kọ̀ọ̀rọ̀', cmdOn: 'tan', cmdOff: 'pa', cmdMode: 'ipò_ìrì', cmdDuration: 'àkókò', cmdInfinite: 'àìlópin',
        cmdAll: 'gbogbo', cmdGroups: 'ẹgbẹ́', cmdDms: 'ìkọ̀kọ̀', cmdInc: 'fìkún', cmdExc: 'yọ̀kúrò', cmdInclude: 'fìkún', cmdExclude: 'yọ̀kúrò',
        cmdAdd: 'fì', cmdRemove: 'yọ̀', cmdClear: 'kọ́', cmdList: 'àkójọ', cmdStatus: 'ipò',
        numsHint: '<nọ́mbà>', numHint: '<nọ́mbà>',
        settingsTitle: 'ÈTÒ GBÌGBỌ̀NSỌ ÀTI KÍKỌ̀', cmdsTitle: 'ÀṢẸ GBÌGBỌ̀NSỌ ÀTI KÍKỌ̀',
        status: 'Ipò', duration: 'Àkókò', infinite: 'Àìlópin', allChats: 'Gbogbo Ìfọ̀rọ̀wérọ̀', groups: 'Àwọn Ẹgbẹ́', dms: 'Ìfọ̀rọ̀wérọ̀ Ìkọ̀kọ̀',
        filter: 'Àṣàyàn', sessions: 'Àkókò Ìṣiṣẹ́', include: 'Fì Kún', exclude: 'Yọ̀ Kúrò', inc: 'Fì Kún', exc: 'Yọ̀ Kúrò', none: 'Kò sí',
        on: 'Ṣiṣẹ́', off: 'Pípà', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'TI ṢIṢẸ́ TẸ́LẸ̀', alreadyEnabledLine: 'Gbìgbọ̀nsọ àti kíkọ̀ ti wà ní *ṢIṢẸ́*.',
        alreadyDisabledTitle: 'TI PA TẸ́LẸ̀', alreadyDisabledLine: 'Gbìgbọ̀nsọ àti kíkọ̀ ti wà ní *PÍPÀ*.',
        alreadySetTitle: 'TI WÀ NÍBẸ̀', alreadyAddedTitle: 'TI WÀ NÍBẸ̀', alreadyInListTip: 'Nọ́mbà wà nínú àkójọ.',
        notInListTitle: 'KÒ SÍ NÍNÚ ÀKÓJỌ', nothingToRemoveTip: 'Kò sí nǹkan láti yọ̀.',
        alreadyEmptyTitle: 'TI ṢÓFO TẸ́LẸ̀', listEmptyTip: 'Àkójọ ti ṣófo tẹ́lẹ̀.',
        missingNumTitle: 'KÒ SÍ NỌ́MBÀ', missingNumLine: 'Tẹ nọ́mbà kan tàbí jù bẹ́ẹ̀ lọ.',
    },
    ig: {
        cmdName: 'ndekọ_ideihea', cmdOn: 'gbanye', cmdOff: 'gbanyụọ', cmdMode: 'ụdị', cmdDuration: 'ogologo_oge', cmdInfinite: 'enweghị_njedebe',
        cmdAll: 'nile', cmdGroups: 'otu', cmdDms: 'nzuzo', cmdInc: 'tinye', cmdExc: 'wepụ', cmdInclude: 'tinye', cmdExclude: 'wepụ',
        cmdAdd: 'tinye', cmdRemove: 'wepụ', cmdClear: 'kpochapụ', cmdList: 'ndepụta', cmdStatus: 'ọnọdụ',
        numsHint: '<nọmba>', numHint: '<nọmba>',
        settingsTitle: 'NTỌALA NDEKỌ NA IDE IHEA', cmdsTitle: 'IWU NDEKỌ NA IDE IHEA',
        status: 'Ọnọdụ', duration: 'Ogologo Oge', infinite: 'Enweghị Njedebe', allChats: 'Mkparịta Ụka Nile', groups: 'Otu Ndị', dms: 'Ozi Nzuzo',
        filter: 'Nzacha', sessions: 'Oge Ọrụ', include: 'Tinye', exclude: 'Wepụ', inc: 'Tinye', exc: 'Wepụ', none: 'Ọ dịghị',
        on: 'Gbanyere', off: 'Gbanyụrụ', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'AGBANYEWOLA', alreadyEnabledLine: 'Ndekọ na ide ihea agbanyewola *ON*.',
        alreadyDisabledTitle: 'AGBANYỤWOLA', alreadyDisabledLine: 'Ndekọ na ide ihea agbanyụwola *OFF*.',
        alreadySetTitle: 'EDOWOLA', alreadyAddedTitle: 'ATỊNYEWOLA', alreadyInListTip: 'Nọmba dị na ndepụta.',
        notInListTitle: 'ADỊGHỊ NA NDEPỤTA', nothingToRemoveTip: 'Ọ dịghị ihe ewepụrụ.',
        alreadyEmptyTitle: 'Ọ BỤ EFUFU MBỤ', listEmptyTip: 'Ndepụta tọgbọrọ chakoo.',
        missingNumTitle: 'ENWEGHỊ NỌMBA', missingNumLine: 'Tinye opekata mpe 1 nọmba.',
    },
    fr: {
        cmdName: 'enregfrappeauto', cmdOn: 'activer', cmdOff: 'désactiver', cmdMode: 'mode', cmdDuration: 'durée', cmdInfinite: 'infini',
        cmdAll: 'tous', cmdGroups: 'groupes', cmdDms: 'privés', cmdInc: 'inc', cmdExc: 'exc', cmdInclude: 'inclure', cmdExclude: 'exclure',
        cmdAdd: 'ajouter', cmdRemove: 'retirer', cmdClear: 'effacer', cmdList: 'liste', cmdStatus: 'statut',
        numsHint: '<numéros>', numHint: '<numéro>',
        settingsTitle: 'RÉGLAGES ENREG & FRAPPE AUTO', cmdsTitle: 'CMDS ENREG & FRAPPE AUTO',
        status: 'État', duration: 'Durée', infinite: 'Infini', allChats: 'Tous Chats', groups: 'Groupes', dms: 'Messages Privés',
        filter: 'Filtre', sessions: 'Sessions', include: 'Inclure', exclude: 'Exclure', inc: 'Inc', exc: 'Exc', none: 'Aucun',
        on: 'Activé', off: 'Désactivé', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'DÉJÀ ACTIVÉ', alreadyEnabledLine: 'Enreg & frappe auto déjà *ACTIF*.',
        alreadyDisabledTitle: 'DÉJÀ DÉSACTIVÉ', alreadyDisabledLine: 'Enreg & frappe auto déjà *INACTIF*.',
        alreadySetTitle: 'DÉJÀ DÉFINI', alreadyAddedTitle: 'DÉJÀ AJOUTÉ', alreadyInListTip: 'Numéro déjà dans la liste.',
        notInListTitle: 'ABSENT DE LA LISTE', nothingToRemoveTip: 'Rien à supprimer.',
        alreadyEmptyTitle: 'DÉJÀ VIDE', listEmptyTip: 'La liste est déjà vide.',
        missingNumTitle: 'NUMÉRO MANQUANT', missingNumLine: 'Indiquez au moins 1 numéro.',
    },
    de: {
        cmdName: 'autoaufnahmetippen', cmdOn: 'an', cmdOff: 'aus', cmdMode: 'modus', cmdDuration: 'dauer', cmdInfinite: 'unendlich',
        cmdAll: 'alle', cmdGroups: 'gruppen', cmdDms: 'direkt', cmdInc: 'ein', cmdExc: 'aus', cmdInclude: 'einschließen', cmdExclude: 'ausschließen',
        cmdAdd: 'hinzufügen', cmdRemove: 'entfernen', cmdClear: 'leeren', cmdList: 'liste', cmdStatus: 'status',
        numsHint: '<nummern>', numHint: '<nummer>',
        settingsTitle: 'AUTO-AUFNAHME & TIPPEN', cmdsTitle: 'AUTO-AUFNAHME & TIPPEN BEFEHLE',
        status: 'Status', duration: 'Dauer', infinite: 'Unendlich', allChats: 'Alle Chats', groups: 'Gruppen', dms: 'Direktnachrichten',
        filter: 'Filter', sessions: 'Sitzungen', include: 'Einschließen', exclude: 'Ausschließen', inc: 'Ein', exc: 'Aus', none: 'Keine',
        on: 'Ein', off: 'Aus', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'BEREITS AKTIVIERT', alreadyEnabledLine: 'Auto-Aufnahme & Tippen ist bereits *AN*.',
        alreadyDisabledTitle: 'BEREITS DEAKTIVIERT', alreadyDisabledLine: 'Auto-Aufnahme & Tippen ist bereits *AUS*.',
        alreadySetTitle: 'BEREITS GESETZT', alreadyAddedTitle: 'BEREITS HINZUGEFÜGT', alreadyInListTip: 'Nummer bereits in Liste.',
        notInListTitle: 'NICHT IN LISTE', nothingToRemoveTip: 'Nichts zum Entfernen.',
        alreadyEmptyTitle: 'BEREITS LEER', listEmptyTip: 'Liste ist bereits leer.',
        missingNumTitle: 'NUMMER FEHLT', missingNumLine: 'Mindestens 1 Nummer angeben.',
    },
    ar: {
        cmdName: 'تسجيل_كتابة_تلقائي', cmdOn: 'تشغيل', cmdOff: 'إيقاف', cmdMode: 'الوضع', cmdDuration: 'المدة', cmdInfinite: 'لانهائي',
        cmdAll: 'الكل', cmdGroups: 'مجموعات', cmdDms: 'خاص', cmdInc: 'تضمين', cmdExc: 'استبعاد', cmdInclude: 'تضمين', cmdExclude: 'استبعاد',
        cmdAdd: 'إضافة', cmdRemove: 'حذف', cmdClear: 'مسح', cmdList: 'قائمة', cmdStatus: 'حالة',
        numsHint: '<أرقام>', numHint: '<رقم>',
        settingsTitle: 'إعدادات التسجيل والكتابة', cmdsTitle: 'أوامر التسجيل والكتابة',
        status: 'الحالة', duration: 'المدة', infinite: 'لانهائي', allChats: 'كل المحادثات', groups: 'المجموعات', dms: 'الرسائل الخاصة',
        filter: 'الفلتر', sessions: 'الجلسات', include: 'تضمين', exclude: 'استبعاد', inc: 'تضمين', exc: 'استبعاد', none: 'لا يوجد',
        on: 'مفعل', off: 'معطل', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'مفعل مسبقا', alreadyEnabledLine: 'التسجيل والكتابة التلقائية *مفعل*.',
        alreadyDisabledTitle: 'معطل مسبقا', alreadyDisabledLine: 'التسجيل والكتابة التلقائية *معطل*.',
        alreadySetTitle: 'مضبوط مسبقا', alreadyAddedTitle: 'مضاف مسبقا', alreadyInListTip: 'الرقم موجود في القائمة.',
        notInListTitle: 'غير موجود بالقائمة', nothingToRemoveTip: 'لا يوجد شيء للحذف.',
        alreadyEmptyTitle: 'فارغ مسبقا', listEmptyTip: 'القائمة فارغة بالفعل.',
        missingNumTitle: 'الرقم مطلوب', missingNumLine: 'أدخل رقما واحدا على الأقل.',
    },
    zh: {
        cmdName: '自动录音输入', cmdOn: '开启', cmdOff: '关闭', cmdMode: '模式', cmdDuration: '时长', cmdInfinite: '无限',
        cmdAll: '全部', cmdGroups: '群聊', cmdDms: '私聊', cmdInc: '包含', cmdExc: '排除', cmdInclude: '包含', cmdExclude: '排除',
        cmdAdd: '添加', cmdRemove: '移除', cmdClear: '清空', cmdList: '列表', cmdStatus: '状态',
        numsHint: '<号码>', numHint: '<号码>',
        settingsTitle: '自动录音与输入设置', cmdsTitle: '自动录音与输入命令',
        status: '状态', duration: '时长', infinite: '无限', allChats: '所有聊天', groups: '群聊', dms: '私聊',
        filter: '过滤', sessions: '会话', include: '包含', exclude: '排除', inc: '包含', exc: '排除', none: '无',
        on: '开启', off: '关闭', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: '已开启', alreadyEnabledLine: '自动录音与输入已*开启*。',
        alreadyDisabledTitle: '已关闭', alreadyDisabledLine: '自动录音与输入已*关闭*。',
        alreadySetTitle: '已设置', alreadyAddedTitle: '已添加', alreadyInListTip: '号码已在列表中。',
        notInListTitle: '不在列表中', nothingToRemoveTip: '没有可移除的号码。',
        alreadyEmptyTitle: '已为空', listEmptyTip: '列表已经为空。',
        missingNumTitle: '缺少号码', missingNumLine: '请至少输入 1 个号码。',
    },
    hi: {
        cmdName: 'ऑटोरिकॉर्डटाइप', cmdOn: 'चालू', cmdOff: 'बंद', cmdMode: 'मोड', cmdDuration: 'अवधि', cmdInfinite: 'असीमित',
        cmdAll: 'सभी', cmdGroups: 'ग्रुप', cmdDms: 'निजी', cmdInc: 'शामिल', cmdExc: 'बाहर', cmdInclude: 'शामिल', cmdExclude: 'बाहर',
        cmdAdd: 'जोड़ें', cmdRemove: 'हटाएं', cmdClear: 'साफ़', cmdList: 'सूची', cmdStatus: 'स्थिति',
        numsHint: '<नंबर>', numHint: '<नंबर>',
        settingsTitle: 'ऑटो रिकॉर्ड व टाइप सेटिंग्स', cmdsTitle: 'ऑटो रिकॉर्ड व टाइप कमांड्स',
        status: 'स्थिति', duration: 'अवधि', infinite: 'असीमित', allChats: 'सभी चैट', groups: 'ग्रुप्स', dms: 'निजी संदेश',
        filter: 'फ़िल्टर', sessions: 'सत्र', include: 'शामिल', exclude: 'बाहर रखें', inc: 'शामिल', exc: 'बाहर', none: 'कोई नहीं',
        on: 'चालू', off: 'बंद', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'पहले से चालू है', alreadyEnabledLine: 'ऑटो रिकॉर्ड व टाइप पहले से *चालू* है।',
        alreadyDisabledTitle: 'पहले से बंद है', alreadyDisabledLine: 'ऑटो रिकॉर्ड व टाइप पहले से *बंद* है।',
        alreadySetTitle: 'पहले से सेट है', alreadyAddedTitle: 'पहले से जुड़ा है', alreadyInListTip: 'नंबर सूची में पहले से है।',
        notInListTitle: 'सूची में नहीं है', nothingToRemoveTip: 'हटाने के लिए कुछ नहीं।',
        alreadyEmptyTitle: 'पहले से खाली है', listEmptyTip: 'सूची पहले से खाली है।',
        missingNumTitle: 'नंबर दर्ज करें', missingNumLine: 'कम से कम 1 नंबर दें।',
    },
    es: {
        cmdName: 'autograbarescribir', cmdOn: 'activar', cmdOff: 'desactivar', cmdMode: 'modo', cmdDuration: 'duración', cmdInfinite: 'infinito',
        cmdAll: 'todos', cmdGroups: 'grupos', cmdDms: 'privados', cmdInc: 'inc', cmdExc: 'exc', cmdInclude: 'incluir', cmdExclude: 'excluir',
        cmdAdd: 'agregar', cmdRemove: 'quitar', cmdClear: 'limpiar', cmdList: 'lista', cmdStatus: 'estado',
        numsHint: '<números>', numHint: '<número>',
        settingsTitle: 'AJUSTES AUTO GRABAR Y ESCRIBIR', cmdsTitle: 'CMDS AUTO GRABAR Y ESCRIBIR',
        status: 'Estado', duration: 'Duración', infinite: 'Infinito', allChats: 'Todos Chats', groups: 'Grupos', dms: 'Chats Privados',
        filter: 'Filtro', sessions: 'Sesiones', include: 'Incluir', exclude: 'Excluir', inc: 'Inc', exc: 'Exc', none: 'Ninguno',
        on: 'Activado', off: 'Desactivado', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'YA ACTIVADO', alreadyEnabledLine: 'Auto grabar y escribir ya está *ACTIVO*.',
        alreadyDisabledTitle: 'YA DESACTIVADO', alreadyDisabledLine: 'Auto grabar y escribir ya está *INACTIVO*.',
        alreadySetTitle: 'YA CONFIGURADO', alreadyAddedTitle: 'YA AGREGADO', alreadyInListTip: 'Número ya en la lista.',
        notInListTitle: 'NO EN LISTA', nothingToRemoveTip: 'Nada que eliminar.',
        alreadyEmptyTitle: 'YA ESTÁ VACÍO', listEmptyTip: 'La lista ya está vacía.',
        missingNumTitle: 'FALTA NÚMERO', missingNumLine: 'Indica al menos 1 número.',
    },
    pt: {
        cmdName: 'autogravardigitar', cmdOn: 'ativar', cmdOff: 'desativar', cmdMode: 'modo', cmdDuration: 'duração', cmdInfinite: 'infinito',
        cmdAll: 'todos', cmdGroups: 'grupos', cmdDms: 'diretos', cmdInc: 'inc', cmdExc: 'exc', cmdInclude: 'incluir', cmdExclude: 'excluir',
        cmdAdd: 'adicionar', cmdRemove: 'remover', cmdClear: 'limpar', cmdList: 'lista', cmdStatus: 'status',
        numsHint: '<números>', numHint: '<número>',
        settingsTitle: 'CONFIG AUTO GRAVAR E DIGITAR', cmdsTitle: 'CMDS AUTO GRAVAR E DIGITAR',
        status: 'Status', duration: 'Duração', infinite: 'Infinito', allChats: 'Todos Chats', groups: 'Grupos', dms: 'Mensagens Diretas',
        filter: 'Filtro', sessions: 'Sessões', include: 'Incluir', exclude: 'Excluir', inc: 'Inc', exc: 'Exc', none: 'Nenhum',
        on: 'Ligado', off: 'Desligado', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'JÁ ATIVADO', alreadyEnabledLine: 'Auto gravar e digitar já *LIGADO*.',
        alreadyDisabledTitle: 'JÁ DESATIVADO', alreadyDisabledLine: 'Auto gravar e digitar já *DESLIGADO*.',
        alreadySetTitle: 'JÁ DEFINIDO', alreadyAddedTitle: 'JÁ ADICIONADO', alreadyInListTip: 'Número já está na lista.',
        notInListTitle: 'NÃO ESTÁ NA LISTA', nothingToRemoveTip: 'Nada para remover.',
        alreadyEmptyTitle: 'JÁ ESTÁ VAZIO', listEmptyTip: 'A lista já está vazia.',
        missingNumTitle: 'FALTA NÚMERO', missingNumLine: 'Informe ao menos 1 número.',
    },
    ru: {
        cmdName: 'автозаписьпечать', cmdOn: 'вкл', cmdOff: 'выкл', cmdMode: 'режим', cmdDuration: 'длительность', cmdInfinite: 'бесконечно',
        cmdAll: 'все', cmdGroups: 'группы', cmdDms: 'личные', cmdInc: 'вклсписок', cmdExc: 'исклсписок', cmdInclude: 'включить', cmdExclude: 'исключить',
        cmdAdd: 'добавить', cmdRemove: 'удалить', cmdClear: 'очистить', cmdList: 'список', cmdStatus: 'статус',
        numsHint: '<номера>', numHint: '<номер>',
        settingsTitle: 'НАСТРОЙКИ АВТОЗАПИСИ И ПЕЧАТИ', cmdsTitle: 'КОМАНДЫ АВТОЗАПИСИ И ПЕЧАТИ',
        status: 'Статус', duration: 'Длительность', infinite: 'Бесконечно', allChats: 'Все Чаты', groups: 'Группы', dms: 'Личные Чаты',
        filter: 'Фильтр', sessions: 'Сессии', include: 'Включить', exclude: 'Исключить', inc: 'Вкл', exc: 'Искл', none: 'Нет',
        on: 'Вкл', off: 'Выкл', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'УЖЕ ВКЛЮЧЕНО', alreadyEnabledLine: 'Автозапись и печать уже *ВКЛ*.',
        alreadyDisabledTitle: 'УЖЕ ВЫКЛЮЧЕНО', alreadyDisabledLine: 'Автозапись и печать уже *ВЫКЛ*.',
        alreadySetTitle: 'УЖЕ ЗАДАНО', alreadyAddedTitle: 'УЖЕ ДОБАВЛЕНО', alreadyInListTip: 'Номер уже в списке.',
        notInListTitle: 'НЕТ В СПИСКЕ', nothingToRemoveTip: 'Нечего удалять.',
        alreadyEmptyTitle: 'УЖЕ ПУСТО', listEmptyTip: 'Список уже пуст.',
        missingNumTitle: 'НУЖЕН НОМЕР', missingNumLine: 'Укажите хотя бы 1 номер.',
    },
    ur: {
        cmdName: 'آٹو_ریکارڈ_ٹائپنگ', cmdOn: 'آن', cmdOff: 'آف', cmdMode: 'موڈ', cmdDuration: 'مدت', cmdInfinite: 'لامحدود',
        cmdAll: 'سب', cmdGroups: 'گروپس', cmdDms: 'نجی', cmdInc: 'شامل', cmdExc: 'خارج', cmdInclude: 'شامل', cmdExclude: 'خارج',
        cmdAdd: 'شامل_کریں', cmdRemove: 'ہٹائیں', cmdClear: 'صاف', cmdList: 'فہرست', cmdStatus: 'حالت',
        numsHint: '<نمبرز>', numHint: '<نمبر>',
        settingsTitle: 'آٹو ریکارڈ اور ٹائپنگ سیٹنگز', cmdsTitle: 'آٹو ریکارڈ اور ٹائپنگ کمانڈز',
        status: 'حالت', duration: 'مدت', infinite: 'لامحدود', allChats: 'تمام چیٹس', groups: 'گروپس', dms: 'نجی پیغامات',
        filter: 'فلٹر', sessions: 'سیشنز', include: 'شامل کریں', exclude: 'خارج کریں', inc: 'شامل', exc: 'خارج', none: 'کوئی نہیں',
        on: 'آن', off: 'آف', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'پہلے سے آن ہے', alreadyEnabledLine: 'آٹو ریکارڈ اور ٹائپنگ پہلے سے *آن* ہے۔',
        alreadyDisabledTitle: 'پہلے سے آف ہے', alreadyDisabledLine: 'آٹو ریکارڈ اور ٹائپنگ پہلے سے *آف* ہے۔',
        alreadySetTitle: 'پہلے سے سیٹ ہے', alreadyAddedTitle: 'پہلے سے شامل ہے', alreadyInListTip: 'نمبر پہلے سے فہرست میں ہے۔',
        notInListTitle: 'فہرست میں نہیں', nothingToRemoveTip: 'ہٹانے کے لیے کچھ نہیں۔',
        alreadyEmptyTitle: 'پہلے سے خالی ہے', listEmptyTip: 'فہرست پہلے سے خالی ہے۔',
        missingNumTitle: 'نمبر درکار ہے', missingNumLine: 'کم از کم 1 نمبر لکھیں۔',
    },
    bn: {
        cmdName: 'অটোরেকর্ডটাইপ', cmdOn: 'চালু', cmdOff: 'বন্ধ', cmdMode: 'মোড', cmdDuration: 'সময়কাল', cmdInfinite: 'অসীম',
        cmdAll: 'সব', cmdGroups: 'গ্রুপ', cmdDms: 'ব্যক্তিগত', cmdInc: 'যোগ', cmdExc: 'বাদ', cmdInclude: 'অন্তর্ভুক্ত', cmdExclude: 'বাদ',
        cmdAdd: 'যোগ_করুন', cmdRemove: 'সরান', cmdClear: 'মুছুন', cmdList: 'তালিকা', cmdStatus: 'অবস্থা',
        numsHint: '<নম্বর>', numHint: '<নম্বর>',
        settingsTitle: 'অটো রেকর্ড ও টাইপিং সেটিংস', cmdsTitle: 'অটো রেকর্ড ও টাইপিং কমান্ডস',
        status: 'অবস্থা', duration: 'সময়কাল', infinite: 'অসীম', allChats: 'সব চ্যাট', groups: 'গ্রুপসমূহ', dms: 'সরাসরি চ্যাট',
        filter: 'ফিল্টার', sessions: 'সেশন', include: 'অন্তর্ভুক্ত', exclude: 'বাদ দিন', inc: 'যোগ', exc: 'বাদ', none: 'নেই',
        on: 'চালু', off: 'বন্ধ', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ইতিমধ্যে চালু আছে', alreadyEnabledLine: 'অটো রেকর্ড ও টাইপিং ইতিমধ্যে *চালু*।',
        alreadyDisabledTitle: 'ইতিমধ্যে বন্ধ আছে', alreadyDisabledLine: 'অটো রেকর্ড ও টাইপিং ইতিমধ্যে *বন্ধ*।',
        alreadySetTitle: 'ইতিমধ্যে সেট করা', alreadyAddedTitle: 'ইতিমধ্যে যুক্ত আছে', alreadyInListTip: 'নম্বর ইতিমধ্যে তালিকায় আছে।',
        notInListTitle: 'তালিকায় নেই', nothingToRemoveTip: 'সরানোর কিছু নেই।',
        alreadyEmptyTitle: 'ইতিমধ্যে খালি', listEmptyTip: 'তালিকা ইতিমধ্যে খালি।',
        missingNumTitle: 'নম্বর প্রয়োজন', missingNumLine: 'অন্তত ১টি নম্বর দিন।',
    },
    pcm: {
        cmdName: 'autorecordtype', cmdOn: 'on', cmdOff: 'off', cmdMode: 'mode', cmdDuration: 'duration', cmdInfinite: 'infinite',
        cmdAll: 'all', cmdGroups: 'groups', cmdDms: 'dms', cmdInc: 'inc', cmdExc: 'exc', cmdInclude: 'include', cmdExclude: 'exclude',
        cmdAdd: 'add', cmdRemove: 'remove', cmdClear: 'clear', cmdList: 'list', cmdStatus: 'status',
        numsHint: '<numbers>', numHint: '<number>',
        settingsTitle: 'AUTORECORDTYPE SETTINGS', cmdsTitle: 'AUTORECORDTYPE CMDS',
        status: 'Status', duration: 'Duration', infinite: 'Infinite', allChats: 'All Chats', groups: 'Groups', dms: 'DMs',
        filter: 'Filter', sessions: 'Sessions', include: 'Include', exclude: 'Exclude', inc: 'Inc', exc: 'Exc', none: 'None',
        on: 'On', off: 'Off', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'E DON ON BEFORE', alreadyEnabledLine: 'Auto-Record-Type don *ON* before.',
        alreadyDisabledTitle: 'E DON OFF BEFORE', alreadyDisabledLine: 'Auto-Record-Type don *OFF* before.',
        alreadySetTitle: 'E DON DEY SO', alreadyAddedTitle: 'E DON DEY INSIDE', alreadyInListTip: 'Number don dey list.',
        notInListTitle: 'NO DEY INSIDE LIST', nothingToRemoveTip: 'Nothing to comot.',
        alreadyEmptyTitle: 'E DON EMPTY', listEmptyTip: 'List don empty before.',
        missingNumTitle: 'NO NUMBER', missingNumLine: 'Put at least 1 number.',
    },
    it: {
        cmdName: 'autoregistradigita', cmdOn: 'attiva', cmdOff: 'disattiva', cmdMode: 'modalità', cmdDuration: 'durata', cmdInfinite: 'infinito',
        cmdAll: 'tutto', cmdGroups: 'gruppi', cmdDms: 'privati', cmdInc: 'inc', cmdExc: 'esc', cmdInclude: 'includi', cmdExclude: 'escludi',
        cmdAdd: 'aggiungi', cmdRemove: 'rimuovi', cmdClear: 'svuota', cmdList: 'lista', cmdStatus: 'stato',
        numsHint: '<numeri>', numHint: '<numero>',
        settingsTitle: 'IMPOSTAZIONI AUTO REGISTRA E DIGITA', cmdsTitle: 'CMDS AUTO REGISTRA E DIGITA',
        status: 'Stato', duration: 'Durata', infinite: 'Infinito', allChats: 'Tutte Chat', groups: 'Gruppi', dms: 'Chat Private',
        filter: 'Filtro', sessions: 'Sessioni', include: 'Includi', exclude: 'Escludi', inc: 'Inc', exc: 'Esc', none: 'Nessuno',
        on: 'Attivo', off: 'Spento', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'GIÀ ATTIVO', alreadyEnabledLine: 'Auto registra e digita già *ATTIVO*.',
        alreadyDisabledTitle: 'GIÀ SPENTO', alreadyDisabledLine: 'Auto registra e digita già *SPENTO*.',
        alreadySetTitle: 'GIÀ IMPOSTATO', alreadyAddedTitle: 'GIÀ AGGIUNTO', alreadyInListTip: 'Numero già in elenco.',
        notInListTitle: 'NON IN ELENCO', nothingToRemoveTip: 'Nulla da rimuovere.',
        alreadyEmptyTitle: 'GIÀ VUOTO', listEmptyTip: 'Elenco già vuoto.',
        missingNumTitle: 'NUMERO MANCANTE', missingNumLine: 'Inserisci almeno 1 numero.',
    },
    id: {
        cmdName: 'rekamketikotomatis', cmdOn: 'aktif', cmdOff: 'mati', cmdMode: 'mode', cmdDuration: 'durasi', cmdInfinite: 'tanpa_batas',
        cmdAll: 'semua', cmdGroups: 'grup', cmdDms: 'pribadi', cmdInc: 'masuk', cmdExc: 'keluar', cmdInclude: 'sertakan', cmdExclude: 'kecualikan',
        cmdAdd: 'tambah', cmdRemove: 'hapus', cmdClear: 'bersihkan', cmdList: 'daftar', cmdStatus: 'status',
        numsHint: '<nomor>', numHint: '<nomor>',
        settingsTitle: 'ATURAN REKAM & KETIK OTOMATIS', cmdsTitle: 'PERINTAH REKAM & KETIK OTOMATIS',
        status: 'Status', duration: 'Durasi', infinite: 'Tanpa Batas', allChats: 'Semua Chat', groups: 'Grup', dms: 'Pesan Pribadi',
        filter: 'Filter', sessions: 'Sesi', include: 'Sertakan', exclude: 'Kecualikan', inc: 'Masuk', exc: 'Keluar', none: 'Tidak ada',
        on: 'Aktif', off: 'Nonaktif', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'SUDAH AKTIF', alreadyEnabledLine: 'Rekam & ketik otomatis sudah *AKTIF*.',
        alreadyDisabledTitle: 'SUDAH NONAKTIF', alreadyDisabledLine: 'Rekam & ketik otomatis sudah *NONAKTIF*.',
        alreadySetTitle: 'SUDAH DIATUR', alreadyAddedTitle: 'SUDAH DITAMBAH', alreadyInListTip: 'Nomor sudah ada di daftar.',
        notInListTitle: 'TIDAK DI DAFTAR', nothingToRemoveTip: 'Tidak ada yang dihapus.',
        alreadyEmptyTitle: 'SUDAH KOSONG', listEmptyTip: 'Daftar sudah kosong.',
        missingNumTitle: 'NOMOR KOSONG', missingNumLine: 'Masukkan minimal 1 nomor.',
    },
    ja: {
        cmdName: '自動録音入力', cmdOn: 'オン', cmdOff: 'オフ', cmdMode: 'モード', cmdDuration: '時間', cmdInfinite: '無制限',
        cmdAll: '全', cmdGroups: 'グループ', cmdDms: '個人', cmdInc: '追加', cmdExc: '除外', cmdInclude: '含める', cmdExclude: '除外',
        cmdAdd: '追加', cmdRemove: '削除', cmdClear: 'クリア', cmdList: '一覧', cmdStatus: '状態',
        numsHint: '<番号>', numHint: '<番号>',
        settingsTitle: '自動録音・入力設定', cmdsTitle: '自動録音・入力コマンド',
        status: '状態', duration: '時間', infinite: '無制限', allChats: '全チャット', groups: 'グループ', dms: '個人チャット',
        filter: 'フィルター', sessions: 'セッション', include: '含める', exclude: '除外する', inc: '追加', exc: '除外', none: 'なし',
        on: 'オン', off: 'オフ', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'すでにオンです', alreadyEnabledLine: '自動録音・入力はすでに*オン*。',
        alreadyDisabledTitle: 'すでにオフです', alreadyDisabledLine: '自動録音・入力はすでに*オフ*。',
        alreadySetTitle: 'すでに設定済み', alreadyAddedTitle: 'すでに追加済み', alreadyInListTip: 'リストにすでにあります。',
        notInListTitle: 'リストにありません', nothingToRemoveTip: '削除対象がありません。',
        alreadyEmptyTitle: 'すでに空です', listEmptyTip: 'リストはすでに空です。',
        missingNumTitle: '番号が必要', missingNumLine: '1つ以上の番号を指定。',
    },
    sw: {
        cmdName: 'rekodiandikaoto', cmdOn: 'washa', cmdOff: 'zima', cmdMode: 'hali_njia', cmdDuration: 'muda', cmdInfinite: 'bila_kikomo',
        cmdAll: 'zote', cmdGroups: 'vikundi', cmdDms: 'binafsi', cmdInc: 'jumuisha', cmdExc: 'ondoa', cmdInclude: 'jumuisha', cmdExclude: 'ondoa',
        cmdAdd: 'ongeza', cmdRemove: 'futa', cmdClear: 'futa_zote', cmdList: 'orodha', cmdStatus: 'hali',
        numsHint: '<namba>', numHint: '<namba>',
        settingsTitle: 'MIPANGILIO REKODI & ANDIKA OTO', cmdsTitle: 'AMRI ZA REKODI & ANDIKA OTO',
        status: 'Hali', duration: 'Muda', infinite: 'Bila Kikomo', allChats: 'Gumzo Zote', groups: 'Vikundi', dms: 'Ujumbe Binafsi',
        filter: 'Kichujio', sessions: 'Vikao', include: 'Jumuisha', exclude: 'Ondoa', inc: 'Jumuisha', exc: 'Ondoa', none: 'Hakuna',
        on: 'Washa', off: 'Zima', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'IMESHAWASHWA', alreadyEnabledLine: 'Rekodi & andika oto imeshawashwa.',
        alreadyDisabledTitle: 'IMESHAZIMWA', alreadyDisabledLine: 'Rekodi & andika oto imeshazimwa.',
        alreadySetTitle: 'IMESHAWEKWA', alreadyAddedTitle: 'IMESHAONGEZWA', alreadyInListTip: 'Nambari tayari ipo.',
        notInListTitle: 'HAIPO ORODHANI', nothingToRemoveTip: 'Hakuna cha kuondoa.',
        alreadyEmptyTitle: 'TAYARI TUPU', listEmptyTip: 'Orodha tayari ni tupu.',
        missingNumTitle: 'NAMBA INAHITAJIKA', missingNumLine: 'Weka angalau namba 1.',
    },
    tr: {
        cmdName: 'otokayityazma', cmdOn: 'aç', cmdOff: 'kapat', cmdMode: 'mod', cmdDuration: 'süre', cmdInfinite: 'sınırsız',
        cmdAll: 'tümü', cmdGroups: 'gruplar', cmdDms: 'özel', cmdInc: 'dahil', cmdExc: 'hariç', cmdInclude: 'dahilet', cmdExclude: 'hariçtut',
        cmdAdd: 'ekle', cmdRemove: 'sil', cmdClear: 'temizle', cmdList: 'liste', cmdStatus: 'durum',
        numsHint: '<numaralar>', numHint: '<numara>',
        settingsTitle: 'OTO KAYIT & YAZMA AYARLARI', cmdsTitle: 'OTO KAYIT & YAZMA KOMUTLARI',
        status: 'Durum', duration: 'Süre', infinite: 'Sınırsız', allChats: 'Tüm Sohbetler', groups: 'Gruplar', dms: 'Özel Mesajlar',
        filter: 'Filtre', sessions: 'Oturumlar', include: 'Dahil Et', exclude: 'Hariç Tut', inc: 'Dahil', exc: 'Hariç', none: 'Yok',
        on: 'Açık', off: 'Kapalı', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ZATEN AÇIK', alreadyEnabledLine: 'Oto kayıt & yazma zaten *AÇIK*.',
        alreadyDisabledTitle: 'ZATEN KAPALI', alreadyDisabledLine: 'Oto kayıt & yazma zaten *KAPALI*.',
        alreadySetTitle: 'ZATEN AYARLI', alreadyAddedTitle: 'ZATEN EKLİ', alreadyInListTip: 'Numara zaten listede.',
        notInListTitle: 'LİSTEDE YOK', nothingToRemoveTip: 'Silinecek bir şey yok.',
        alreadyEmptyTitle: 'ZATEN BOŞ', listEmptyTip: 'Liste zaten boş.',
        missingNumTitle: 'NUMARA EKSİK', missingNumLine: 'En az 1 numara girin.',
    },
    ko: {
        cmdName: '자동녹음입력', cmdOn: '켬', cmdOff: '끔', cmdMode: '모드', cmdDuration: '시간', cmdInfinite: '무제한',
        cmdAll: '전체', cmdGroups: '그룹', cmdDms: '개인', cmdInc: '포함', cmdExc: '제외', cmdInclude: '포함', cmdExclude: '제외',
        cmdAdd: '추가', cmdRemove: '제거', cmdClear: '비우기', cmdList: '목록', cmdStatus: '상태',
        numsHint: '<번호>', numHint: '<번호>',
        settingsTitle: '자동녹음·입력 설정', cmdsTitle: '자동녹음·입력 명령어',
        status: '상태', duration: '시간', infinite: '무제한', allChats: '모든 채팅', groups: '그룹', dms: '개인 채팅',
        filter: '필터', sessions: '세션', include: '포함', exclude: '제외', inc: '포함', exc: '제외', none: '없음',
        on: '켜짐', off: '꺼짐', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: '이미 켜져 있음', alreadyEnabledLine: '자동녹음·입력이 이미 *켜짐*.',
        alreadyDisabledTitle: '이미 꺼져 있음', alreadyDisabledLine: '자동녹음·입력이 이미 *꺼짐*.',
        alreadySetTitle: '이미 설정됨', alreadyAddedTitle: '이미 추가됨', alreadyInListTip: '번호가 이미 목록에 있음.',
        notInListTitle: '목록에 없음', nothingToRemoveTip: '삭제할 항목 없음.',
        alreadyEmptyTitle: '이미 비어있음', listEmptyTip: '목록이 이미 비어있음.',
        missingNumTitle: '번호 필요', missingNumLine: '번호를 1개 이상 입력.',
    },
    vi: {
        cmdName: 'tựđộngghiâmõ', cmdOn: 'bật', cmdOff: 'tắt', cmdMode: 'chếđộ', cmdDuration: 'thờilượng', cmdInfinite: 'vôhạn',
        cmdAll: 'tấtcả', cmdGroups: 'nhóm', cmdDms: 'riêng', cmdInc: 'gồm', cmdExc: 'trừ', cmdInclude: 'baogồm', cmdExclude: 'loạitrừ',
        cmdAdd: 'thêm', cmdRemove: 'xóa', cmdClear: 'dọn', cmdList: 'danhsách', cmdStatus: 'trạngthái',
        numsHint: '<số>', numHint: '<số>',
        settingsTitle: 'CÀI ĐẶT TỰ ĐỘNG GHI ÂM & GÕ', cmdsTitle: 'LỆNH TỰ ĐỘNG GHI ÂM & GÕ',
        status: 'Trạng thái', duration: 'Thời lượng', infinite: 'Vô hạn', allChats: 'Mọi Trò Chuyện', groups: 'Nhóm', dms: 'Tin Nhắn Riêng',
        filter: 'Bộ lọc', sessions: 'Phiên', include: 'Bao gồm', exclude: 'Loại trừ', inc: 'Gồm', exc: 'Trừ', none: 'Không có',
        on: 'Bật', off: 'Tắt', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ĐÃ BẬT SẴN', alreadyEnabledLine: 'Tự động ghi âm & gõ đã *BẬT*.',
        alreadyDisabledTitle: 'ĐÃ TẮT SẴN', alreadyDisabledLine: 'Tự động ghi âm & gõ đã *TẮT*.',
        alreadySetTitle: 'ĐÃ CÀI ĐẶT', alreadyAddedTitle: 'ĐÃ THÊM SẴN', alreadyInListTip: 'Số đã có trong danh sách.',
        notInListTitle: 'KHÔNG CÓ TRONG DS', nothingToRemoveTip: 'Không có gì để xóa.',
        alreadyEmptyTitle: 'ĐÃ TRỐNG SẴN', listEmptyTip: 'Danh sách đã trống.',
        missingNumTitle: 'THIẾU SỐ', missingNumLine: 'Nhập ít nhất 1 số.',
    },
    ta: {
        cmdName: 'தானியங்கிபதிவுதட்டச்சு', cmdOn: 'ஆன்', cmdOff: 'ஆஃப்', cmdMode: 'முறை', cmdDuration: 'காலம்', cmdInfinite: 'முடிவிலி',
        cmdAll: 'அனைத்து', cmdGroups: 'குழுக்கள்', cmdDms: 'தனிப்பட்ட', cmdInc: 'சேர்', cmdExc: 'நீக்கு', cmdInclude: 'சேர்', cmdExclude: 'நீக்கு',
        cmdAdd: 'கூட்டு', cmdRemove: 'அழி', cmdClear: 'காலியாக்கு', cmdList: 'பட்டியல்', cmdStatus: 'நிலை',
        numsHint: '<எண்கள்>', numHint: '<எண்>',
        settingsTitle: 'தானியங்கி பதிவு & தட்டச்சு', cmdsTitle: 'தானியங்கி பதிவு & தட்டச்சு கட்டளை',
        status: 'நிலை', duration: 'காலம்', infinite: 'முடிவிலி', allChats: 'அனைத்து அரட்டை', groups: 'குழுக்கள்', dms: 'தனிப்பட்டவை',
        filter: 'வடிகட்டி', sessions: 'அமர்வுகள்', include: 'சேர்', exclude: 'நீக்கு', inc: 'சேர்', exc: 'நீக்கு', none: 'ஏதுமில்லை',
        on: 'ஆன்', off: 'ஆஃப்', onSign: '✓', offSign: '✕',
        alreadyEnabledTitle: 'ஏற்கனவே ஆன்', alreadyEnabledLine: 'தானியங்கி பதிவு & தட்டச்சு *ஆன்* உள்ளது.',
        alreadyDisabledTitle: 'ஏற்கனவே ஆஃப்', alreadyDisabledLine: 'தானியங்கி பதிவு & தட்டச்சு *ஆஃப்* உள்ளது.',
        alreadySetTitle: 'ஏற்கனவே அமைக்கப்பட்டது', alreadyAddedTitle: 'ஏற்கனவே சேர்க்கப்பட்டது', alreadyInListTip: 'எண் பட்டியலில் உள்ளது.',
        notInListTitle: 'பட்டியலில் இல்லை', nothingToRemoveTip: 'நீக்க எதுவுமில்லை.',
        alreadyEmptyTitle: 'ஏற்கனவே காலி', listEmptyTip: 'பட்டியல் காலியாக உள்ளது.',
        missingNumTitle: 'எண் தேவை', missingNumLine: 'குறைந்தது 1 எண் தருக.',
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
    reg('mode', [d.cmdMode, en.cmdMode, 'mode']);
    reg('duration', [d.cmdDuration, en.cmdDuration, 'duration', 'dur']);
    reg('infinite', [d.cmdInfinite, en.cmdInfinite, 'infinite', 'inf']);
    reg('all', [d.cmdAll, en.cmdAll, 'all']);
    reg('groups', [d.cmdGroups, en.cmdGroups, 'groups']);
    reg('dms', [d.cmdDms, en.cmdDms, 'dms']);
    reg('+inc', [`+${d.cmdInc}`, `+${en.cmdInc}`, '+inc', 'addinc', 'incadd']);
    reg('+exc', [`+${d.cmdExc}`, `+${en.cmdExc}`, '+exc', 'addexc', 'excadd']);
    reg('inc', [d.cmdInc, en.cmdInc, 'inc']);
    reg('exc', [d.cmdExc, en.cmdExc, 'exc']);
    reg('include', [d.cmdInclude, en.cmdInclude, 'include']);
    reg('exclude', [d.cmdExclude, en.cmdExclude, 'exclude']);
    reg('add', [d.cmdAdd, en.cmdAdd, 'add']);
    reg('remove', [d.cmdRemove, en.cmdRemove, 'remove', 'del', 'delete']);
    reg('clear', [d.cmdClear, en.cmdClear, 'clear']);
    reg('list', [d.cmdList, en.cmdList, 'list', 'numbers', 'nums', 'show']);
    reg('status', [d.cmdStatus, en.cmdStatus, 'status']);

    for (const entry of Object.values(AUTORECORDTYPE_I18N)) {
        const pairs = [
            ['on', entry.cmdOn], ['off', entry.cmdOff], ['mode', entry.cmdMode],
            ['duration', entry.cmdDuration], ['infinite', entry.cmdInfinite],
            ['all', entry.cmdAll], ['groups', entry.cmdGroups], ['dms', entry.cmdDms],
            ['+inc', entry.cmdInc ? `+${entry.cmdInc}` : null],
            ['+exc', entry.cmdExc ? `+${entry.cmdExc}` : null],
            ['inc', entry.cmdInc], ['exc', entry.cmdExc],
            ['include', entry.cmdInclude], ['exclude', entry.cmdExclude],
            ['add', entry.cmdAdd], ['remove', entry.cmdRemove],
            ['clear', entry.cmdClear], ['list', entry.cmdList], ['status', entry.cmdStatus],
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
