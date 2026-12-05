// Auto Cast: builds character sheets for people met during a chat and keeps them in a World Info book.
// Everything is operated from one window opened through the wand menu.

const MODULE = 'auto_cast';
const TAG = 'autocast';
const LOG = '[AutoCast]';
// Stands for {{user}} in everything sent to the analysis model. It must not be a SillyTavern macro: the earlier
// "<USER>" is a legacy one, and requests through the chat model had it replaced by the persona's name on the way out.
const USER_TOKEN = '[[USER]]';
const EMPTY_VALUE_RE = /^(unknown|n\/a|none|null|not (yet )?(stated|established|mentioned|specified|known|shown)|unspecified|tbd|\?+|-+)\.?$/i;
const LONG_VALUE = 110;
const SEED_TITLE = 'NOT YET REVEALED';
const SEED_NOTE = '(Narrator only. These are true, but unknown in-story. Use them as subtext: let them subtly color how the character behaves so the player can sense something is off. Surface them gradually through events and consequences\u2014never dump them in exposition and never reveal them all at once.)';
const SEED_MAX = 3;
const LORE_KINDS = ['place', 'faction', 'item', 'rule', 'event'];
const LORE_KIND_HELP = {
    place: 'a named location',
    faction: 'a named group, organization, or family',
    item: 'a named or distinctive object',
    rule: 'a concrete system or norm of the world itself (magic, law, tech, social order, or custom)',
    event: 'a notable past or present event known in-world',
};
const LORE_KIND_LABEL = { place: '\uC7A5\uC18C', faction: '\uC870\uC9C1', item: '\uBB3C\uAC74', rule: '\uC138\uACC4\uAD00', event: '\uC0AC\uAC74' };

/** World-note titles carry their kind, e.g. "[kind] name". */
function loreTitle(kind, name) {
    return `[${LORE_KIND_LABEL[kind] ?? LORE_KIND_LABEL.place}] ${name}`;
}
const LORE_PENDING_MAX = 30;
/** The two lines of a world note that are not its text: the name and the kind. */
const LORE_HEAD_RE = /^(#\s|Kind:\s)/i;

/** World base, the always-on core of a setting: [key, label written to World Info, label on screen, example] */
const BASE_FIELDS = [
    ['era', 'Era and setting', '시대와 배경', '예: 마법이 일상인 근세풍 왕국'],
    ['premise', 'Core premise', '핵심 설정', '예: 귀족만 마법을 쓸 수 있고, 학교가 그 자격을 정한다'],
    ['places', 'Key places', '주요 장소', '예: 왕립 마법학교, 수도, 국경의 숲'],
    ['powers', 'Key powers', '주요 세력', '예: 왕실, 마탑, 상인 길드'],
];
/** Story direction, chosen per chat: [key, label on screen, example] */
const TONE_FIELDS = [
    ['genre', '장르', '예: 개그, 뽕빨'],
    ['mood', '분위기', '예: 웃기고 어이없는, 가벼운'],
    ['avoid', '피할 흐름', '예: 진지하고 무거운 드라마로 흘러가기'],
];
const BASE_TITLE = '[세계관 기초]';
const BASE_HEAD = '# World setting';
const WORLD_SYSTEM = 'You are a worldbuilding assistant for a roleplay story. You write compact setting notes for a narrator model to read. Output a single valid JSON object and nothing else, and never wrap it in markdown code fences.';

const DEFAULT_TEMPLATE = `## IDENTITY
- Name
- Also called+: nicknames, titles, or other names people use for them
- Age
- Gender
- Species or ethnicity
- Birthday
- Occupation
- Lives in
- Social standing: class, rank, wealth, or reputation

## LOOKS
- Height and body type
- Face
- Hair
- Eyes
- Skin and marks: scars, tattoos, piercings, birthmarks
- Typical outfit: how they usually dress, not what they wore in one scene
- Voice: how the voice sounds
- Smell: their usual scent, not a passing smell from one scene
- First impression: what a stranger notices first

## PERSONALITY
- Core personality: who they are at heart, in one or two sentences
- Traits: comma-separated adjectives
- With strangers: how they behave around people they do not know
- With people they trust
- Values: what they stand by or refuse to do
- Likes
- Dislikes
- Fears
- Strengths
- Weaknesses: flaws and blind spots
- Under pressure: how they act when stressed, cornered, or angry

## DRIVE
- Goal: the larger aim that drives them, which may be a life goal; not an errand or plan that ends with the current scene or day
- Motivation: why they want it
- Obstacles: what stands in the way

## BACKGROUND
- Where they come from
- Family
- Turning points+: one past event that shaped them per item
- How they met {{user}}
- Where things stand with {{user}} now

## EVERYDAY LIFE
- A normal day: their usual routine, not the events of one day in the story
- Free time: hobbies and pastimes
- Food and drink: lasting tastes and habits, not a single meal
- Home and belongings: where and how they live, plus the few possessions that say something about them; not an inventory of a room seen in one scene
- Money: how they earn it and how they handle it

## MANNERISMS
- Gestures and tics+: one observed gesture, tic, or nervous habit per item
- Routines+: one recurring routine or ritual per item

## ABILITIES
- Bad at
* One item per skill or talent they clearly have, shown by training, a job, or repeated use; not something they merely did once. Use a short skill name as the label

## RELATIONSHIPS
- {{user}}: how they see and treat {{user}}
* max 4: Only people or groups who matter to this character, such as family, close ties, rivals, superiors, or others they deal with again and again. Skip anyone merely mentioned or met in passing. One item per person or group; use their name as the label

## WHAT THEY HIDE
- Secrets+: one secret per item
- Private wishes
- Regret or shame

## SPEECH
- Way of talking: tone, pace, formality, dialect
- Calls {{user}}: the exact word or name they use
- Pet phrases+: one recurring word or phrase per item, verbatim
* max 4: Only lines that capture this character's voice or their relationship with {{user}}, copied verbatim in double quotes. Prefer lines spoken to {{user}}. Skip greetings, filler, and routine exchanges. Label each as "Line (situation)"

## BODY
- Build undressed
- Chest
- Genitals
- Sensitive spots
- How the body reacts: their typical physical responses, not a single moment

## INTIMACY
- Experience
- In love: how they court and show affection
- In bed: behavior and temperament
- Preferred role
- Turn-ons: comma-separated; only what clearly works for them, not one passing reaction
- Limits: what they refuse or cannot stand, as stated or clearly shown

## TRIVIA
* Small lasting facts that say something about them and fit nowhere else; not passing details of a scene. Use a short topic as the label
`;

/** Built-in section titles of earlier versions and the titles that replaced them. */
const LEGACY_SECTION_TITLES = { 'history': 'BACKGROUND', 'people': 'RELATIONSHIPS', 'odds and ends': 'TRIVIA' };
/** Built-in field labels of earlier versions and the labels that replaced them. */
const LEGACY_FIELD_LABELS = {
    'wants right now': 'Goal',
    'current goal': 'Goal',
    'reason behind it': 'Motivation',
    'what stands in the way': 'Obstacles',
    'in one sentence': 'Core personality',
    'temperament': 'Traits',
    'enjoys': 'Likes',
    'cannot stand': 'Dislikes',
    'afraid of': 'Fears',
    'flaws and blind spots': 'Weaknesses',
};
/** Built-in personality and drive lines that went back to plain names: [earlier line, current line or lines]. */
const TEMPLATE_LABEL_UPGRADES = [
    ['- In one sentence', '- Core personality: who they are at heart, in one or two sentences'],
    ['- Temperament: comma-separated adjectives', '- Traits: comma-separated adjectives'],
    ['- Enjoys', '- Likes'],
    ['- Cannot stand', '- Dislikes'],
    ['- Afraid of', '- Fears'],
    ['- Flaws and blind spots', '- Strengths\n- Weaknesses: flaws and blind spots'],
    ['- Current goal: the larger aim that drives them, which may be a life goal; not an errand or plan that ends with the current scene or day', '- Goal: the larger aim that drives them, which may be a life goal; not an errand or plan that ends with the current scene or day'],
    ['- Reason behind it', '- Motivation: why they want it'],
    ['- What stands in the way', '- Obstacles: what stands in the way'],
];
/** The second goal line of earlier templates. It said the same as the goal above it, so it leaves along with the rename. */
const TEMPLATE_DROPPED_LINE = '- Wants in the long run';

/** Built-in template lines that gained a hint against recording one scene: [earlier line, current line]. */
const TEMPLATE_HINT_UPGRADES = [
    ['- Typical outfit', '- Typical outfit: how they usually dress, not what they wore in one scene'],
    ['- Smell', '- Smell: their usual scent, not a passing smell from one scene'],
    ['- A normal day', '- A normal day: their usual routine, not the events of one day in the story'],
    ['- Food and drink', '- Food and drink: lasting tastes and habits, not a single meal'],
    ['* One item per skill or talent; use a short skill name as the label', '* One item per skill or talent they clearly have, shown by training, a job, or repeated use; not something they merely did once. Use a short skill name as the label'],
    ['- How the body reacts', '- How the body reacts: their typical physical responses, not a single moment'],
    ['- Turn-ons: comma-separated', '- Turn-ons: comma-separated; only what clearly works for them, not one passing reaction'],
    ['- Limits', '- Limits: what they refuse or cannot stand, as stated or clearly shown'],
    ['* Small concrete facts that fit nowhere else; use a short topic as the label', '* Small lasting facts that say something about them and fit nowhere else; not passing details of a scene. Use a short topic as the label'],
];

const DEFAULT_NAME_GUIDE = [
    'Choose grounded names that fit the setting\'s culture, era, and social class\u2014names real people there would plausibly bear.',
    'Skip the first clich\u00e9 or fiction-overused name that comes to mind, and avoid symbolic "meaning" names that mirror the character\'s traits or role.',
    'Ensure every new name is distinct in sound, spelling, and initial letter/cadence from existing characters.',
].join(' ');

const DEFAULT_CHAR_GUIDE = [
    'Treat every new named character as a real person, not a plot device:',
    '- Give them an independent agenda unrelated to {{user}}, one detail that contradicts their first impression, and a distinct speech rhythm/mannerism unique among the cast.',
    '- On their first real appearance, weave a brief, concrete visual impression naturally into the action\u2014enough to picture them clearly (approximate age/build, hair and eyes, attire, and one distinctive physical detail) without pausing the scene for a list.',
    '- If they fit a familiar archetype, subvert at least one expected trait.',
    '- Reveal their history and inner life gradually through actions, choices, and subtext rather than exposition dumps.',
    '- Name and flesh out a new face only when they meaningfully engage with {{user}} beyond a brief transaction; keep background crowds unnamed and avoid overcrowding the scene.',
].join('\n');

const DEFAULT_BANNED_NAMES = 'Elara, Kael, Vance, Thorne, Lyra, Silas, Julian, Marcus, Elena, Aria, Sterling, Mercer, Voss, Raven, Ash';

const LEGACY_CHAR_GUIDES = [['When the story brings in a new named character, write a person rather than a plot device.',
    'Give them an aim of their own that does not revolve around {{user}}, one trait that cuts against the first impression they make, and a distinct way of speaking and carrying themselves that nobody else in the cast shares.',
    'Do not build anyone from a stock archetype alone; when a familiar type fits, bend at least one trait the type would predict.',
    'Show who they are through what they do, choose, and say. Let their details surface a little at a time over several scenes instead of explaining them on arrival.',
    'Do not fill the world only with nameless extras: when {{user}} deals with someone directly for more than a passing moment, give that person a name and enough presence that they could return later. Do not add more people than the scene needs.',].join(' '),
    [
        'Treat every new named character as a real person, not a plot device:',
        '- Give them an independent agenda unrelated to {{user}}, one detail that contradicts their first impression, and a distinct speech rhythm/mannerism unique among the cast.',
        '- If they fit a familiar archetype, subvert at least one expected trait.',
        '- Reveal them gradually through actions, choices, and subtext rather than exposition dumps.',
        '- Name and flesh out a new face only when they meaningfully engage with {{user}} beyond a brief transaction; keep background crowds unnamed and avoid overcrowding the scene.',
    ].join('\n'),
];
const LEGACY_NAME_GUIDES = [['When a new character needs a name, pick one that fits the culture, era, and social background of the setting, the kind of name a real person of that place and time could plausibly carry.',
    'Reach past the first name that comes to mind: prefer a less common but believable name over one that is overused in fiction.',
    'Do not choose a name because its meaning describes the character\'s personality, looks, or role.',
    'Do not reuse a name already in the story, and avoid names that sound or look close to an existing character\'s name.',].join(' ')];

const defaultSettings = Object.freeze({
    enabled: true,
    worldName: '',
    profileId: '',
    trProfileId: '',
    trTimeout: 90,
    mode: 'interval',
    interval: 3,
    maxCharacters: 10,
    sticky: 3,
    titlePrefix: '[\uC778\uBB3C] ',
    entryPosition: '0',
    entryOrder: 100,
    entryDepth: 4,
    updateMode: 'lock',
    maxMessages: 12,
    maxTokens: 2000,
    criteria: '',
    bans: '',
    notify: true,
    listCap: 8,
    freeCap: 12,
    sheetTokens: 2500,
    charGuide: true,
    charGuideText: DEFAULT_CHAR_GUIDE,
    nameGuide: true,
    nameGuideText: DEFAULT_NAME_GUIDE,
    bannedNames: DEFAULT_BANNED_NAMES,
    viewLang: 'Korean',
    showKo: false,
    labelTr: {},
    seeds: false,
    seedSpoiler: true,
    seedChance: 50,
    seedMinLines: 6,
    lore: false,
    loreKinds: { place: true, faction: true, item: true, rule: true, event: true },
    loreMax: 20,
    loreTokens: 300,
    baseTokens: 400,
    altKeys: true,
    nameLang: 'auto',
    toneDepth: 4,
    lorePending: {},
    loreDismissed: {},
    defaultsVersion: 9,
    template: DEFAULT_TEMPLATE,
    blocked: {},
});

// ---------------------------------------------------------------------------
// Settings and per-chat state
// ---------------------------------------------------------------------------

function upgradeTemplateLabels(template) {
    const upgrades = new Map(TEMPLATE_LABEL_UPGRADES);
    const lines = String(template ?? '').split('\n');
    const hasStrengths = lines.some(l => /^- Strengths\b/.test(l));
    // The second goal line goes only where the built-in goal line is still there to take its place.
    const hasGoal = lines.some(l => l.trimEnd() === TEMPLATE_LABEL_UPGRADES.find(([, next]) => next.startsWith('- Goal:'))[0]);
    return lines.flatMap((line) => {
        const key = line.trimEnd();
        if (key === TEMPLATE_DROPPED_LINE) return hasGoal ? [] : [line];
        const next = upgrades.get(key);
        if (!next) return [line];
        return [hasStrengths ? next.replace('- Strengths\n', '') : next];
    }).join('\n');
}

function getSettings() {
    const { extensionSettings } = SillyTavern.getContext();
    const fresh = !extensionSettings[MODULE];
    if (fresh) {
        extensionSettings[MODULE] = structuredClone(defaultSettings);
    }
    const s = extensionSettings[MODULE];
    const hadVersion = Object.hasOwn(s, 'defaultsVersion');
    if (!fresh && !hadVersion) s.defaultsVersion = 1;
    for (const key of Object.keys(defaultSettings)) {
        if (!Object.hasOwn(s, key)) {
            s[key] = structuredClone(defaultSettings[key]);
        }
    }
    if (!s.blocked || typeof s.blocked !== 'object') s.blocked = {};
    for (const key of ['loreKinds', 'lorePending', 'loreDismissed', 'labelTr']) {
        if (!s[key] || typeof s[key] !== 'object') s[key] = structuredClone(defaultSettings[key]);
    }
    if (!fresh && !(s.defaultsVersion >= 2)) {
        // Upgrade untouched built-in texts saved by an earlier version; anything the user edited stays.
        if (LEGACY_CHAR_GUIDES.includes(s.charGuideText)) s.charGuideText = DEFAULT_CHAR_GUIDE;
        if (LEGACY_NAME_GUIDES.includes(s.nameGuideText)) s.nameGuideText = DEFAULT_NAME_GUIDE;
        if (!String(s.bannedNames ?? '').trim()) s.bannedNames = DEFAULT_BANNED_NAMES;
        s.defaultsVersion = 2;
    }
    if (!fresh && !(s.defaultsVersion >= 3)) {
        if (s.maxCharacters === 5) s.maxCharacters = 10;
        s.defaultsVersion = 3;
    }
    if (!fresh && !(s.defaultsVersion >= 4)) {
        // Speech samples: keep few and telling ones. Rewrites only the untouched built-in line of a saved template.
        s.template = String(s.template ?? '').replace(
            /^\* Lines the character actually said, copied verbatim in double quotes; label each as "(Line|Sample) \(situation\)"[ \t]*$/m,
            (_, word) => `* max 4: Only lines that capture this character's voice or their relationship with {{user}}, copied verbatim in double quotes. Prefer lines spoken to {{user}}. Skip greetings, filler, and routine exchanges. Label each as "${word} (situation)"`,
        );
        s.defaultsVersion = 4;
    }
    if (!fresh && !(s.defaultsVersion >= 5)) {
        if (LEGACY_CHAR_GUIDES.includes(s.charGuideText)) s.charGuideText = DEFAULT_CHAR_GUIDE;
        s.defaultsVersion = 5;
    }
    if (!fresh && !(s.defaultsVersion >= 6)) {
        // Renamed built-in sections. Rewrites only the untouched heading lines of a saved template.
        const titles = parseTemplate(s.template).map(sec => norm(sec.title));
        s.template = String(s.template ?? '').replace(
            /^(##[ \t]*)(HISTORY|PEOPLE|ODDS AND ENDS)((?:[ \t]*\[\s*18\s*\+\s*\])?[ \t]*)$/gm,
            (line, head, title, tail) => {
                const renamed = LEGACY_SECTION_TITLES[norm(title)];
                return titles.includes(norm(renamed)) ? line : head + renamed + tail;
            },
        );
        s.defaultsVersion = 6;
    }
    if (!fresh && !(s.defaultsVersion >= 7)) {
        // Keeps sheets from turning into a scene log. Rewrites only the untouched built-in lines of a saved template.
        s.template = String(s.template ?? '')
            .replace(/^- Wants right now[ \t]*$/m, '- Current goal: the larger aim that drives them, which may be a life goal; not an errand or plan that ends with the current scene or day')
            .replace(/^- Home and belongings[ \t]*$/m, '- Home and belongings: where and how they live, plus the few possessions that say something about them; not an inventory of a room seen in one scene')
            .replace(/^(## RELATIONSHIPS(?:[ \t]*\[\s*18\s*\+\s*\])?[ \t]*\n(?:-[^\n]*\n)*)\* One item per other person or group; use their name as the label[ \t]*$/m,
                (_, head) => head + '* max 4: Only people or groups who matter to this character, such as family, close ties, rivals, superiors, or others they deal with again and again. Skip anyone merely mentioned or met in passing. One item per person or group; use their name as the label');
        s.defaultsVersion = 7;
    }
    if (!fresh && !(s.defaultsVersion >= 8)) {
        // More hints against recording one scene. Rewrites only the untouched built-in lines of a saved template.
        const upgrades = new Map(TEMPLATE_HINT_UPGRADES);
        s.template = String(s.template ?? '').split('\n').map(line => upgrades.get(line.trimEnd()) ?? line).join('\n');
        s.defaultsVersion = 8;
    }
    if (!fresh && !(s.defaultsVersion >= 9)) {
        // Plain names for the personality and drive fields. Rewrites only the untouched built-in lines of a saved template.
        s.template = upgradeTemplateLabels(s.template);
        s.defaultsVersion = 9;
    }
    return s;
}

/** World Info book linked to the current chat: the character's own book first, then the chat's book. */
function linkedWorld() {
    const ctx = SillyTavern.getContext();
    let names = [];
    try {
        names = getWorldNames();
    } catch (err) {
        console.debug(LOG, 'world list unavailable', err);
    }
    const ok = (w) => typeof w === 'string' && w && (!names.length || names.includes(w));
    const character = ctx.characterId !== undefined && ctx.characterId !== null ? ctx.characters?.[ctx.characterId] : null;
    const own = character?.data?.extensions?.world;
    if (ok(own)) return own;
    const bound = ctx.chatMetadata?.world_info;
    if (ok(bound)) return bound;
    return '';
}

/** The book sheets are written to: the one picked in the settings, otherwise the linked one. */
function activeWorld() {
    return getSettings()['worldName'] || linkedWorld();
}

function saveSettings() {
    SillyTavern.getContext().saveSettingsDebounced();
    scheduleInjection();
}

function getChatState() {
    const { chatMetadata } = SillyTavern.getContext();
    if (!chatMetadata[MODULE] || typeof chatMetadata[MODULE] !== 'object') {
        chatMetadata[MODULE] = { last: -1, turns: 0 };
    }
    return chatMetadata[MODULE];
}

function saveChatState() {
    SillyTavern.getContext().saveMetadataDebounced();
    scheduleInjection();
}

function hasChat() {
    const id = currentChatId();
    return id !== undefined && id !== null && id !== '';
}

/** Cast roles the user wants this chat to fill: [{ id, label, note, count, filledBy: [names] }] */
function chatRoles() {
    const st = getChatState();
    if (!Array.isArray(st.roles)) st.roles = [];
    for (const r of st.roles) {
        if (!Array.isArray(r.filledBy)) r.filledBy = [];
        if (!Number.isInteger(r.count) || r.count < 1) r.count = 1;
    }
    return st.roles;
}

function currentChatId() {
    const ctx = SillyTavern.getContext();
    return typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : ctx.chatId;
}

// ---------------------------------------------------------------------------
// Pure helpers: template, sheet text <-> data
// ---------------------------------------------------------------------------

function norm(s) {
    return String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function oneLine(s) {
    return String(s ?? '').replace(/\s*\n+\s*/g, ' ').trim();
}

function toModel(s) {
    return String(s ?? '').replace(/\{\{user\}\}/gi, USER_TOKEN);
}

function fromModel(s) {
    return String(s ?? '').replace(/\[\[\s*USER\s*\]\]|<\s*USER\s*>/gi, '{{user}}');
}

/**
 * Template text format:
 *   ## SECTION TITLE
 *   - Label            one value
 *   - Label: hint      one value, with a writing hint
 *   - Label+: hint     several short items collected over time
 *   * hint             the section also accepts extra items with their own labels
 */
function parseTemplate(text) {
    const sections = [];
    let cur = null;
    for (const rawLine of String(text ?? '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('##')) {
            let title = line.replace(/^#+\s*/, '').replace(/\[\s*18\s*\+\s*\]/g, '').trim();
            if (!title) { cur = null; continue; }
            cur = { title, fields: [], free: null, freeMax: null };
            sections.push(cur);
            continue;
        }
        if (!cur) continue;
        if (line.startsWith('*')) {
            let hint = line.replace(/^\*\s*/, '').trim();
            const m = hint.match(/^max\s*(\d+)\s*:?\s*/i);
            if (m) {
                cur.freeMax = Math.max(1, parseInt(m[1], 10));
                hint = hint.slice(m[0].length).trim();
            }
            cur.free = hint || 'Extra items with a short label of your choice';
            continue;
        }
        if (line.startsWith('-')) {
            const body = line.replace(/^-\s*/, '');
            const idx = body.indexOf(':');
            let label = (idx >= 0 ? body.slice(0, idx) : body).trim();
            const hint = idx >= 0 ? body.slice(idx + 1).trim() : '';
            let kind = 'single';
            if (label.endsWith('+')) {
                kind = 'list';
                label = label.slice(0, -1).trim();
            }
            if (label && !cur.fields.some(f => norm(f.label) === norm(label))) {
                cur.fields.push({ label, kind, hint });
            }
        }
    }
    return sections;
}

function emptySheet() {
    return { name: '', sections: {}, extra: [], seeds: [] };
}

function sectionStore(sheet, sec) {
    const key = norm(sec.title);
    if (!sheet.sections[key]) sheet.sections[key] = { fields: {}, free: [] };
    return sheet.sections[key];
}

function parseSheet(content, tpl) {
    const sheet = emptySheet();
    const lines = String(content ?? '').split(/\r?\n/);
    let sec = null;         // template section being read
    let extraBlock = null;  // raw lines of a section the template does not know
    let item = null;
    let inSeeds = false;

    const flushItem = () => {
        if (!item || !sec) { item = null; return; }
        const store = sectionStore(sheet, sec);
        const head = item.head;
        const cont = item.cont.map(x => x.trim()).filter(Boolean);
        const h = norm(head);
        const labelOf = (l) => (h === l || h.startsWith(l + ':'));
        let field = sec.fields.find(f => labelOf(norm(f.label)));
        if (!field) {
            // Sheets written before a built-in field was renamed keep their value under the new label.
            const old = Object.keys(LEGACY_FIELD_LABELS).find(labelOf);
            if (old) field = sec.fields.find(f => norm(f.label) === norm(LEGACY_FIELD_LABELS[old]));
        }
        if (field) {
            const colon = head.indexOf(':');
            const rest = colon >= 0 ? head.slice(colon + 1).trim() : '';
            if (field.kind === 'list') {
                const items = [rest, ...cont].filter(Boolean);
                if (items.length) store.fields[norm(field.label)] = items;
            } else {
                const value = [rest, ...cont].filter(Boolean).join(' ');
                if (value) store.fields[norm(field.label)] = value;
            }
        } else {
            const idx = head.indexOf(':');
            let label = '';
            let rest = head;
            if (idx > 0 && idx <= 60) {
                label = head.slice(0, idx).trim();
                rest = head.slice(idx + 1).trim();
            }
            const value = [rest, ...cont].filter(Boolean).join(' ');
            if (value) store.free.push({ label, value });
        }
        item = null;
    };
    const flushExtra = () => {
        if (extraBlock) {
            const text = extraBlock.join('\n').trimEnd();
            if (text) sheet.extra.push(text);
        }
        extraBlock = null;
    };

    for (const line of lines) {
        if (/^#\s+\S/.test(line) && !sheet.name && !sec && !extraBlock) {
            sheet.name = line.replace(/^#\s+/, '').trim();
            continue;
        }
        if (/^##\s*\S/.test(line)) {
            flushItem();
            flushExtra();
            const title = line.replace(/^#+\s*/, '').replace(/\[\s*18\s*\+\s*\]/g, '').trim();
            inSeeds = norm(title) === norm(SEED_TITLE);
            if (inSeeds) { sec = null; continue; }
            sec = tpl.find(s => norm(s.title) === norm(title)) ?? null;
            if (!sec) {
                // Sheets written before a built-in section was renamed keep their data under the new title.
                const renamed = LEGACY_SECTION_TITLES[norm(title)];
                if (renamed) sec = tpl.find(s => norm(s.title) === norm(renamed)) ?? null;
            }
            if (!sec) extraBlock = [line];
            continue;
        }
        if (inSeeds) {
            const m = line.match(/^-\s*(\S.*)$/);
            if (m) sheet.seeds.push(m[1].trim());
            continue;
        }
        if (extraBlock) { extraBlock.push(line); continue; }
        if (!sec) continue;
        if (/^-\s+\S/.test(line) || /^-\S/.test(line)) {
            flushItem();
            item = { head: line.replace(/^-\s*/, '').trim(), cont: [] };
        } else if (item && line.trim()) {
            item.cont.push(line);
        }
    }
    flushItem();
    flushExtra();
    return sheet;
}

function renderSheet(name, sheet, tpl, { seeds = true } = {}) {
    const out = [`# ${name}`];
    for (const sec of tpl) {
        const store = sheet.sections[norm(sec.title)];
        if (!store) continue;
        const lines = [];
        for (const f of sec.fields) {
            const v = store.fields[norm(f.label)];
            if (Array.isArray(v)) {
                if (v.length) lines.push(`- ${f.label}:`, ...v.map(x => `  ${x}`));
            } else if (v) {
                if (v.length > LONG_VALUE) lines.push(`- ${f.label}:`, `  ${v}`);
                else lines.push(`- ${f.label}: ${v}`);
            }
        }
        for (const it of store.free) {
            if (!it.value) continue;
            if (!it.label) lines.push(`- ${it.value}`);
            else if (it.value.length > LONG_VALUE) lines.push(`- ${it.label}:`, `  ${it.value}`);
            else lines.push(`- ${it.label}: ${it.value}`);
        }
        if (lines.length) out.push('', `## ${sec.title}`, ...lines);
    }
    for (const block of sheet.extra) out.push('', block);
    if (seeds && sheet.seeds?.length) out.push('', `## ${SEED_TITLE}`, SEED_NOTE, ...sheet.seeds.map(x => `- ${x}`));
    return out.join('\n') + '\n';
}

/** Splits the hidden-seed section off a sheet text. */
function splitSeeds(text) {
    const lines = String(text ?? '').split('\n');
    const start = lines.findIndex(l => /^##\s*\S/.test(l) && norm(l.replace(/^#+\s*/, '')) === norm(SEED_TITLE));
    if (start < 0) return { body: String(text ?? ''), block: '' };
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
        if (/^##\s*\S/.test(lines[i])) { end = i; break; }
    }
    const block = lines.slice(start, end).join('\n').trimEnd();
    const body = [...lines.slice(0, start), ...lines.slice(end)].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
    return { body, block };
}

function progressOf(sheet, tpl) {
    let filled = 0;
    let total = 0;
    for (const sec of tpl) {
        const store = sheet.sections[norm(sec.title)];
        for (const f of sec.fields) {
            total++;
            const v = store?.fields[norm(f.label)];
            if (Array.isArray(v) ? v.length : v) filled++;
        }
    }
    return { filled, total };
}

function emptyFieldsOf(sheet, tpl) {
    const list = [];
    for (const sec of tpl) {
        const store = sheet.sections[norm(sec.title)];
        for (const f of sec.fields) {
            if (f.kind !== 'single') continue;
            if (!store?.fields[norm(f.label)]) list.push(`${sec.title} > ${f.label}`);
        }
    }
    return list;
}

/** Applies one reported fact. Returns 'single', 'list' or 'free' when the sheet changed, otherwise false. */
function applyUpdate(sheet, tpl, update, { updateMode, listCap = 8, freeCap = 12 }) {
    const sec = tpl.find(s => norm(s.title) === norm(update?.section));
    if (!sec) return false;
    const label = oneLine(fromModel(update.field));
    const value = oneLine(fromModel(update.value));
    if (!label || !value || EMPTY_VALUE_RE.test(value)) return false;
    const store = sectionStore(sheet, sec);
    const field = sec.fields.find(f => norm(f.label) === norm(label));
    if (field) {
        const key = norm(field.label);
        if (field.kind === 'list') {
            const items = Array.isArray(store.fields[key]) ? store.fields[key] : [];
            if (items.length >= listCap || items.some(x => norm(x) === norm(value))) return false;
            items.push(value);
            store.fields[key] = items;
            return 'list';
        }
        const old = store.fields[key];
        if (old && (updateMode !== 'update' || norm(old) === norm(value))) return false;
        store.fields[key] = value;
        return 'single';
    }
    if (!sec.free) return false;
    const existing = store.free.find(it => it.label && norm(it.label) === norm(label));
    if (existing) {
        if (updateMode !== 'update' || norm(existing.value) === norm(value)) return false;
        existing.value = value;
        return 'free';
    }
    if (store.free.some(it => norm(it.value) === norm(value))) return false;
    if (store.free.length >= Math.min(freeCap, sec.freeMax ?? Infinity)) {
        // A group with its own item limit may trade an item for a better one once it is full.
        const out = norm(oneLine(fromModel(update.replaces)));
        const at = sec.freeMax && out ? store.free.findIndex(it => it.label && norm(it.label) === out) : -1;
        if (at < 0) return false;
        store.free[at] = { label, value };
        return 'free';
    }
    store.free.push({ label, value });
    return 'free';
}

function setNameField(sheet, tpl, name) {
    for (const sec of tpl) {
        const f = sec.fields.find(x => norm(x.label) === 'name' && x.kind === 'single');
        if (f) {
            const store = sectionStore(sheet, sec);
            if (!store.fields.name) store.fields.name = name;
            return;
        }
    }
}

function extractJson(raw) {
    let text = String(raw ?? '').trim();
    text = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('no JSON object in the reply');
    return JSON.parse(text.slice(start, end + 1));
}

function sameName(a, b) {
    return norm(a) === norm(b) && norm(a) !== '';
}

function openCount(role) {
    return Math.max(0, (role.count || 1) - (role.filledBy?.length || 0));
}

function roleOf(roles, name) {
    return roles.find(r => (r.filledBy ?? []).some(n => sameName(n, name)));
}

function parseNames(text) {
    const out = [];
    for (const part of String(text ?? '').split(/[\n,]+/)) {
        const v = part.trim();
        if (v && !out.some(x => sameName(x, v))) out.push(v);
    }
    return out;
}

/** Text added to the main chat prompt: open cast roles and the naming guide. Empty string when there is nothing to say. */
function buildInjection({ roles, seatsLeft, settings }) {
    if (!settings.enabled) return '';
    const blocks = [];
    const open = roles.filter(r => openCount(r) > 0 && String(r.label ?? '').trim());
    if (open.length && seatsLeft > 0) {
        blocks.push([
            '[Casting notes for the narrator \u2014 quiet suggestions, never mandatory.]',
            'When the plot naturally opens up, you may introduce a new named character fitting one of the open roles below (at most one at a time, with a grounded reason to be present). Never force an entrance during private, isolated, or high-tension scenes, and never reference these notes or role labels in the prose.',
            ...open.map(r => `- ${oneLine(r.label)}${openCount(r) > 1 ? ` (${openCount(r)} still wanted)` : ''}${oneLine(r.note) ? `: ${oneLine(r.note)}` : ''}`),
        ].join('\n'));
    }
    const charGuide = String(settings.charGuideText ?? '').trim();
    if (settings.charGuide && charGuide) {
        blocks.push(['[Writing new characters]', charGuide].join('\n'));
    }
    if (settings.nameGuide) {
        const lines = [];
        const guide = String(settings.nameGuideText ?? '').trim();
        if (guide) lines.push(guide);
        const banned = parseNames(settings.bannedNames);
        if (banned.length) lines.push(`Never use any of these names or close variants: ${banned.join(', ')}.`);
        if (lines.length) blocks.push(['[Naming new characters]', ...lines].join('\n'));
    }
    return blocks.join('\n\n');
}

function buildKeys(name, aliases, oldKeys = []) {
    const keys = [...oldKeys];
    const add = (k) => {
        const v = String(k ?? '').trim();
        if (v.length >= 2 && !keys.some(x => sameName(x, v))) keys.push(v);
    };
    add(name);
    const first = String(name).trim().split(/\s+/)[0];
    if (first && first.length >= 3) add(first);
    for (const a of aliases ?? []) add(a);
    return keys;
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = [
    'You are a strict, literal archivist for an ongoing roleplay story.',
    'You extract established facts from a story excerpt to maintain structured character sheets for non-player characters.',
    'Never continue the story, never add commentary, and never wrap your output in markdown code fences.',
    'Output a single valid JSON object and nothing else.',
].join(' ');

function describeTemplate(tpl) {
    const lines = [];
    for (const sec of tpl) {
        lines.push(`### ${toModel(sec.title)}`);
        for (const f of sec.fields) {
            lines.push(`- ${toModel(f.label)} (${f.kind})${f.hint ? ` - ${toModel(f.hint)}` : ''}`);
        }
        if (sec.free) lines.push(`- (free${sec.freeMax ? `, at most ${sec.freeMax} items in total` : ''}) ${toModel(sec.free)}`);
    }
    return lines.join('\n');
}

function buildPrompt({ tpl, roster, excerpt, excluded, blocked, slots, settings, playerName, roles = [], loreLines = [] }) {
    const lock = settings.updateMode !== 'update';
    const rosterText = roster.length
        ? roster.map(r => {
            const empties = emptyFieldsOf(r.sheet, tpl);
            const alias = r.aliases.length ? ` (aliases: ${r.aliases.join(', ')})` : '';
            const seedList = r.sheet.seeds ?? [];
            const seedLine = seedList.length
                ? `Hidden seeds (not revealed yet): ${toModel(seedList.map((x, i) => `${i + 1}. ${x}`).join(' '))}`
                : (settings.seeds && r.wantSeeds ? 'Hidden seeds: none (needs seeds)' : null);
            return [
                `### ${r.name}${alias}`,
                'Current sheet:',
                toModel(renderSheet(r.name, r.sheet, tpl, { seeds: false }).trim()),
                ...(seedLine ? [seedLine] : []),
                `EMPTY single fields: ${empties.length ? toModel(empties.join('; ')) : 'none'}`,
                ...(r.full ? ['This sheet has reached its size limit: report only EMPTY single fields for this character, no (list) or (free) items.'] : []),
            ].join('\n');
        }).join('\n\n')
        : 'None yet.';

    const openRoles = roles.filter(r => openCount(r) > 0);
    const reserved = Math.min(slots, openRoles.reduce((n, r) => n + openCount(r), 0));
    const roleLines = openRoles.length
        ? [
            '## CAST ROLES',
            'The user hopes to fill these open roles. If a character clearly fits an open role without stretching, put its id in "role"; otherwise use null. Assign at most one role per character.',
            ...openRoles.map(r => `- ${r.id}: ${toModel(oneLine(r.label))}${oneLine(r.note) ? ` - ${toModel(oneLine(r.note))}` : ''} (open: ${openCount(r)})`),
            '',
        ]
        : [];
    const anySeeds = roster.some(r => r.sheet.seeds?.length);
    const seedRule = anySeeds
        ? ['- Hidden seeds listed under a ROSTER character are unrevealed narrator truths, not established facts. Never copy a seed into a sheet field. Only when the EXCERPT actually reveals or confirms a seed, record the revealed fact in the appropriate field and add that seed\'s number to "revealed".']
        : [];
    const seedLines = settings.seeds && roster.some(r => r.wantSeeds)
        ? [
            '## HIDDEN SEEDS',
            'This is the one exception to recording only shown facts. For every ROSTER character marked "needs seeds", invent 1\u20132 unforgettable hidden seeds in "seeds": unseen truths that make this character genuinely magnetic, emotionally resonant, or jaw-dropping once discovered. One brilliant seed beats three mediocre ones.',
            '- Aim for a true recontextualization, not dry backstory trivia. Take a concrete detail already shown in the EXCERPT (a kindness, a cold remark, a quirk, a coincidence, or a choice) and invent the hidden reality that makes that moment hit completely differently in hindsight.',
            '- Let the truth cut deep beneath the surface they project, across the full emotional spectrum: it can be heartbreakingly tragic, unexpectedly tender or noble beneath a harsh exterior, quietly ironic, or chillingly dark and dangerous. Never force darkness where warmth or sorrow hits harder, and do not hold back from unsettling twists when they fit.',
            '- Reject the first clich\u00e9 or stock trope that comes to mind. Invent something specific, unexpected, and tailored strictly to this character\'s exact role and actions in the story.',
            '- Vary the flavor and tone across the cast: check any hidden seeds already listed on the ROSTER and ensure this character\'s secret feels completely different in kind and emotional weight.',
            '- Make it playable: something capable of surfacing through a subtle slip, a quiet moment, an eerie coincidence, or a pivotal choice later.',
            `- One vivid, razor-sharp sentence each\u2014never a vague mood or label. A seed may create tension, longing, danger, or fascination around ${USER_TOKEN}, but never dictates ${USER_TOKEN}'s feelings or actions. Strictly respect ADMISSION CRITERIA and BANNED ELEMENTS.`,
            '- For all other characters, leave "seeds" empty.',
            '',
        ]
        : [];
    const reservedNote = reserved > 0 ? ` (${reserved} reserved for ${reserved === 1 ? 'an open cast role' : 'open cast roles'})` : '';

    return [
        '## TASK',
        '1. Identify characters in the EXCERPT who qualify for a character sheet (matching existing ROSTER entries by name or alias first).',
        '2. Report only newly established facts from the EXCERPT that fit the SHEET TEMPLATE.',
        '',
        '## WHO QUALIFIES',
        '- Named characters who physically appear and act/speak in the EXCERPT. Skip unnamed extras, crowds, and characters only mentioned in passing.',
        '- Before marking a character as new ("is_new": true), check ROSTER names and aliases to avoid duplicates.',
        `- Exclude the player character and characters documented elsewhere: ${excluded.length ? excluded.join(', ') : '(none)'}.`,
        `- Exclude these blocked characters: ${blocked.length ? blocked.join(', ') : '(none)'}.`,
        `- New characters allowed in this reply: ${slots}${reservedNote}. ${slots > 0 ? 'If more qualify, prioritize those most active in the scene.' : 'Do not report any new character; only update the ROSTER.'}`,
        '- ADMISSION CRITERIA set by the user. A new character must clearly satisfy every criterion based on the EXCERPT. If a required detail is still unconfirmed (e.g., unknown age), do not add them yet and set "meets_criteria": false:',
        settings.criteria.trim() ? settings.criteria.trim() : 'None.',
        '',
        '## WHAT TO WRITE',
        '- Record only facts explicitly stated or directly demonstrated in the EXCERPT. Do not infer, extrapolate, embellish, or treat unproven rumors/lies as objective fact.',
        '- A sheet is a lasting profile, not a scene log. Record only what will still be true once the current scene or day is over. Skip passing moods, momentary states, errands, and plans that end within the scene or by the next day, unless they reveal or change something lasting about the character.',
        '- Write each value as a standing trait or pattern, not a retelling of the EXCERPT. Name the habit, preference, or manner that the moment shows, and leave out who did what to whom in this scene.',
        '- Fill a field only when the EXCERPT actually shows what that field asks about. A threat, a tease, a plan, or a single gesture is not evidence of how the character behaves in a situation that has not happened yet; leave that field empty until the story shows it.',
        '- Omit any field with no new information. Never output placeholder values like "unknown", "N/A", or "not mentioned".',
        '- Write values in concise third-person English (1\u20132 sentences max, single line, no line breaks). Exception: for quoted speech samples, keep the quote verbatim in its original language and write only the label in English.',
        `- The player character's lines are prefixed with ${USER_TOKEN}${playerName ? `, and the narrative refers to them as "${playerName}"` : ''}. Always refer to the player character as ${USER_TOKEN}, never by name.`,
        '- BANNED ELEMENTS set by the user. Never record anything matching these, even if it occurs in the EXCERPT:',
        settings.bans.trim() ? settings.bans.trim() : 'None.',
        lock
            ? '- Existing values are locked. Report only fields listed under EMPTY, new items for (list) fields, and new (free) items. Do not repeat already-recorded facts.'
            : '- You may overwrite an existing value only when the EXCERPT clearly shows the fact has changed or provides a concrete correction to a vague earlier entry. Never rephrase unchanged values.',
        '- A (free) group marked "at most N items" may already be full on a character\'s current sheet. Only then, and only when the EXCERPT offers an item that clearly deserves the place more than one already there (a line that shows the character better, a person who matters more to them), report it with "replaces" set to the label of the existing item to drop. Never swap for something that is merely newer; when in doubt, report nothing for that group.',
        ...seedRule,
        '',
        ...roleLines,
        ...seedLines,
        ...loreLines,
        '## SHEET TEMPLATE',
        'Field kinds: (single) = one value; (list) = multiple short items (one item per update); (free) = extra items with a short, specific label you choose.',
        describeTemplate(tpl),
        '',
        '## ROSTER',
        'Existing character sheets. Use their exact listed names.',
        rosterText,
        '',
        '## EXCERPT',
        '<<<',
        excerpt,
        '>>>',
        '',
        '## OUTPUT FORMAT',
        (loreLines.length ? '{"world":[{"kind":"place","name":"name as written in the story","aliases":[],"is_new":true,"text":"what the story established"}],"characters":[{' : '{"characters":[{') + '"name":"full name as used in the story","aliases":["other names or nicknames"],"titles":["forms of address used instead of the name"],"is_new":true,"meets_criteria":true,"role":null,"seeds":[],"revealed":[],"updates":[{"section":"SECTION TITLE","field":"field label","value":"text"}]}]}',
        '- "replaces" is optional and goes inside one update, e.g. {"section":"SECTION TITLE","field":"new label","value":"text","replaces":"existing label"}. Use it only for a full (free) group as described above.',
        '- Copy "section" and "field" verbatim from the template (for (free) items, invent a concise English label).',
        '- Write "name", "aliases", and "titles" exactly as they appear in the story, in the same script. "titles" are forms of address specific to this character, such as a rank, job title, or kinship term; leave out generic ones that could mean anyone, like "sir" or "miss".',
        loreLines.length
            ? '- If nothing qualifies and nothing new is established, reply strictly: {"world":[],"characters":[]}'
            : '- If no character qualifies and nothing new is established, reply strictly: {"characters":[]}',
    ].join('\n');
}

// ---------------------------------------------------------------------------
// World notes (optional): proposals that wait for the user's approval
// ---------------------------------------------------------------------------

function enabledKinds(settings) {
    return LORE_KINDS.filter(k => settings.loreKinds?.[k]);
}

/** Prompt lines asking for world-note proposals. Empty when the feature is off. */
function buildLoreLines({ settings, lore, dismissed, capacity }) {
    const kinds = enabledKinds(settings);
    if (!settings.lore || !kinds.length) return [];
    const words = Math.max(20, Math.round(Number(settings.loreTokens || 300) * 0.6));
    const limit = Math.max(0, Math.min(5, capacity));
    return [
        '## WORLD NOTES',
        'Separately from characters, propose setting notes in "world". The user reviews every proposal before keeping it.',
        ...kinds.map(k => `- kind "${k}": ${LORE_KIND_HELP[k]}`),
        '- Propose a note only for specific, reusable lore explicitly established in the EXCERPT. Skip passing scenery, disposable props, and speculation. If something is stated only as an in-world rumor or belief, frame it as such rather than hard fact.',
        `- Keep "name" and "aliases" verbatim in the story's original script. Write "text" in concise, factual English (max ~${words} words), referring to the player character as ${USER_TOKEN}.`,
        '- To add a newly established fact to one of the EXISTING WORLD NOTES, match its exact name, set "is_new" to false, and put only the new fact in "text" without repeating existing info.',
        `- New notes allowed in this reply: ${limit}. Additions to existing notes do not count toward this limit.`,
        `- Never propose notes for individual characters, or for these dismissed names: ${dismissed.length ? dismissed.join(', ') : '(none)'}.`,
        '- BANNED ELEMENTS apply to world notes as well.',
        'EXISTING WORLD NOTES:',
        lore.length ? lore.map(n => `### ${n.name} (${n.kind})\n${toModel(oneLine(n.text)).slice(0, 600)}`).join('\n') : 'None yet.',
        '',
    ];
}

/** Filters the model's world-note proposals. Returns the ones worth showing to the user. */
function collectLore(result, { settings, lore, pending, dismissed, taken, capacity }) {
    const out = [];
    const kinds = enabledKinds(settings);
    const maxChars = Math.max(200, Number(settings.loreTokens || 300) * 6);
    let room = capacity;
    for (const w of Array.isArray(result?.world) ? result.world : []) {
        const kind = norm(w?.kind);
        const name = oneLine(w?.name);
        const text = oneLine(fromModel(w?.text));
        if (!kinds.includes(kind) || !name || name.length > 80) continue;
        if (text.length < 10 || text.length > maxChars || EMPTY_VALUE_RE.test(text)) continue;
        const aliases = (Array.isArray(w.aliases) ? w.aliases : []).map(oneLine).filter(a => a.length >= 2 && a.length <= 60).slice(0, 5);
        const existing = lore.find(n => sameName(n.name, name) || (n.keys ?? []).some(k => sameName(k, name)));
        const same = (p) => sameName(p.name, name) && norm(p.text) === norm(text);
        if (pending.some(same) || out.some(same)) continue;
        if (existing) {
            if (norm(existing.text).includes(norm(text))) continue;
            out.push({ kind: existing.kind, name: existing.name, aliases: [], text, target: existing.uid });
            continue;
        }
        if (taken.some(n => sameName(n, name)) || dismissed.some(n => sameName(n, name))) continue;
        if ([...pending, ...out].some(p => p.target === null && sameName(p.name, name))) continue;
        if (room <= 0) continue;
        room--;
        out.push({ kind, name, aliases, text, target: null });
    }
    return out.slice(0, Math.max(0, LORE_PENDING_MAX - pending.length));
}

function loreContent(name, kind, text) {
    return `# ${name}\nKind: ${kind}\n${text}\n`;
}

function loreBody(content) {
    return String(content ?? '').split('\n').filter(l => !/^#\s/.test(l) && !/^Kind:\s/i.test(l)).join('\n').trim();
}

// ----- World base and story direction (pure parts) -----

function baseContent(fields) {
    const lines = BASE_FIELDS
        .map(([key, label]) => [label, oneLine(fields?.[key])])
        .filter(([, value]) => value)
        .map(([label, value]) => `${label}: ${value}`);
    return lines.length ? `${BASE_HEAD}\n${lines.join('\n')}\n` : '';
}

function parseBase(content) {
    const out = {};
    for (const line of String(content ?? '').split('\n')) {
        const m = line.match(/^([^:#][^:]*):\s*(.+)$/);
        if (!m) continue;
        const hit = BASE_FIELDS.find(([, label]) => norm(label) === norm(m[1]));
        if (hit) out[hit[0]] = m[2].trim();
    }
    return out;
}

function cleanTone(tone) {
    return Object.fromEntries(TONE_FIELDS.map(([key]) => [key, oneLine(tone?.[key])]));
}

function hasTone(tone) {
    return TONE_FIELDS.some(([key]) => oneLine(tone?.[key]));
}

/** The story direction as an instruction for the chat model. Empty string when nothing is set. */
function buildToneBlock(tone) {
    const t = cleanTone(tone);
    if (!hasTone(t)) return '';
    const lines = ['[Story direction \u2014 subtle baseline for this chat]'];
    if (t.genre) lines.push(`Genre: ${t.genre}`);
    if (t.mood) lines.push(`Mood: ${t.mood}`);
    if (t.genre || t.mood) lines.push('Use this as the natural undercurrent for narration, pacing, and character reactions, while letting individual scenes breathe and shift organically.');
    if (t.avoid) lines.push(`Avoid drifting on your own toward: ${t.avoid} (only go there if the player clearly steers the story that way).`);
    return lines.join('\n');
}

/** True when a text is written mainly in a non-Latin script, i.e. typed in the user's own language rather than in English. */
function mostlyForeign(text) {
    const bare = String(text ?? '').replace(/\{\{user\}\}/gi, '');
    const latin = (bare.match(/\p{Script=Latin}/gu) ?? []).length;
    const other = (bare.match(/[^\p{Script=Latin}\P{L}]/gu) ?? []).length;
    return other > 0 && other >= latin;
}

/** Prompt sections showing what the bot card and the rest of the book already say. `context` is { card, entries: [{ title, text }] }. */
function contextLines(context) {
    const entries = context?.entries ?? [];
    return [
        '## BOT CARD',
        toModel(String(context?.card ?? '').trim()) || 'Empty.',
        '',
        '## OTHER WORLD INFO',
        entries.length ? entries.map(e => `### ${e.title}\n${toModel(e.text)}`).join('\n') : 'None.',
        '',
    ];
}
const CONTEXT_RULE = '- BOT CARD and OTHER WORLD INFO show what this world already contains outside these notes. Match their genre, era, naming style, and facts. Never contradict them, and do not rewrite what they already cover.';

/** Prompt asking how each name is written in the other language, so the keywords fire whichever language the chat is in. */
function buildAltNamePrompt(names, lang) {
    return [
        'For each name in the JSON array below, give how the same name is written in the other language, so that a story told in either language mentions it.',
        `- A name written in ${lang} or another non-Latin script: give its natural English form. Translate meaningful words (titles, kinds of place, organization names) and romanize personal names the usual way.`,
        `- A name written in Latin script: give its natural ${lang} form, transliterating personal names and translating meaningful words.`,
        '- Give one rendering, or two when both are in common use. Never invent a different name, add explanations, or return the input unchanged.',
        '- Reply as {"t":[["..."],["...","..."]]} with exactly one array per input name, in the same order. Use an empty array when a name cannot be rendered.',
        '',
        JSON.stringify(names),
    ].join('\n');
}

/** Prompt that changes one existing world note the way the user asks, leaving the rest of it alone. */
function buildWorldRevisePrompt({ name, kind, lines, instruction, base, lore, settings, context = null, nameLang = 'English' }) {
    const words = Math.max(20, Math.round(Number(settings.loreTokens || 300) * 0.6));
    return [
        '## TASK',
        'Revise one setting note of a roleplay world the way the INSTRUCTION asks.',
        '- Change only what the INSTRUCTION asks for. Copy every line it does not touch exactly as it is, word for word.',
        '- Stay consistent with WORLD SETTING and OTHER NOTES. Never contradict them.',
        CONTEXT_RULE,
        '- Keep it concrete and playable: no plot, no scenes, and no named individual characters the note does not already have.',
        `- Decide nothing about the player character (${USER_TOKEN}).`,
        `- Concise, factual English, one fact or closely related group of facts per line. The whole note stays within about ${words} words.`,
        `- Write proper names in ${nameLang}.`,
        '- BANNED ELEMENTS set by the user. Never include anything matching these:',
        String(settings.bans ?? '').trim() || 'None.',
        '',
        '## WORLD SETTING',
        toModel(String(base ?? '').trim()) || 'Not written yet.',
        '',
        ...contextLines(context),
        '## OTHER NOTES',
        lore.length ? lore.map(n => `### ${n.name} (${n.kind})\n${toModel(oneLine(n.text)).slice(0, 400)}`).join('\n') : 'None.',
        '',
        '## NOTE TO REVISE',
        `### ${name} (${kind})`,
        ...lines.map(l => toModel(l)),
        '',
        '## INSTRUCTION',
        toModel(String(instruction ?? '').trim()),
        '',
        '## OUTPUT FORMAT',
        '{"lines":["first line of the revised note","second line"]}',
    ].join('\n');
}

/** Replaces every whole occurrence of the old names in a text. `pairs` is [[old, new]], longest old name first. */
function swapNames(text, pairs) {
    let out = String(text ?? '');
    for (const [from, to] of pairs) {
        const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // A Latin name must stand alone as a word; other scripts take particles right after the name.
        const re = mostlyForeign(from) ? new RegExp(esc, 'g') : new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'gu');
        out = out.replace(re, () => to);
    }
    return out;
}

/** The names of an entry that still need a second-language keyword. */
function altSources(entry) {
    const meta = entry[TAG];
    const done = Array.isArray(meta.altFor) ? meta.altFor : [];
    const names = meta.type === 'lore'
        ? [meta.name, ...(Array.isArray(entry.key) ? entry.key : []).filter(k => !sameName(k, meta.name) && !(meta.alt ?? []).some(a => sameName(a, k))).slice(0, 3)]
        : [meta.name, ...(Array.isArray(meta.aliases) ? meta.aliases : []).slice(0, 3)];
    const out = [];
    for (const n of names.map(oneLine)) {
        if (n.length >= 2 && n.length <= 60 && !done.some(d => sameName(d, n)) && !out.some(x => sameName(x, n))) out.push(n);
    }
    return out;
}

/** Adds the renderings of one name to an entry's keywords. Returns true when a keyword was added. */
function addAltKeys(entry, source, renderings) {
    const meta = entry[TAG];
    if (!Array.isArray(entry.key)) entry.key = [];
    if (!Array.isArray(meta.alt)) meta.alt = [];
    if (!Array.isArray(meta.altFor)) meta.altFor = [];
    meta.altFor.push(source);
    let added = false;
    for (const r of (Array.isArray(renderings) ? renderings : []).map(oneLine).slice(0, 2)) {
        const short = mostlyForeign(r) ? r.length < 2 : r.length < 3;
        if (!r || short || r.length > 60 || sameName(r, source) || entry.key.some(k => sameName(k, r))) continue;
        entry.key.push(r);
        meta.alt.push(r);
        added = true;
    }
    return added;
}

const BASE_FILL_HINTS = {
    era: 'when and where the story takes place, in one or two sentences',
    premise: 'the one or two rules or facts that make this world distinct and that everything else follows from',
    places: 'three to five named locations, each with a few words on what it is',
    powers: 'three to five named groups, institutions, or forces that hold influence, each with a few words on what it wants',
    genre: 'a few genre tags',
    mood: 'a few words for the tone the story should keep',
};

/** Prompt that drafts the still-empty parts of a world base from a short idea. `empty` lists the keys to write. */
function buildBasePrompt({ idea, fields, tone, empty, bans, context = null, nameLang = 'English' }) {
    const labels = Object.fromEntries([...BASE_FIELDS.map(([key, label]) => [key, label]), ['genre', 'Genre'], ['mood', 'Mood']]);
    const current = { ...fields, genre: tone?.genre, mood: tone?.mood };
    const written = Object.keys(labels).filter(key => oneLine(current[key])).map(key => `- ${labels[key]}: ${toModel(oneLine(current[key]))}`);
    return [
        '## TASK',
        'Draft the missing parts of a world setting from the user\'s idea. Write only the fields listed under FIELDS TO WRITE.',
        '- Stay consistent with the IDEA and with everything under ALREADY WRITTEN. Never contradict or rewrite those.',
        CONTEXT_RULE,
        '- Be specific and playable: concrete names, institutions, and rules a narrator can use at once. No vague atmosphere, no plot, no named individual characters.',
        `- Decide nothing about the player character (${USER_TOKEN}).`,
        '- Write concise English, one line per field, at most about 60 words each.',
        `- Write every proper name in ${nameLang}, including names the IDEA gives in another language: render those naturally in ${nameLang}.`,
        '- BANNED ELEMENTS set by the user. Never include anything matching these:',
        String(bans ?? '').trim() || 'None.',
        '',
        '## IDEA',
        toModel(String(idea ?? '').trim()) || '(none given; build on what is already written)',
        '',
        '## ALREADY WRITTEN',
        ...(written.length ? written : ['Nothing yet.']),
        '',
        ...contextLines(context),
        '## FIELDS TO WRITE',
        ...empty.map(key => `- "${key}" (${labels[key]}): ${BASE_FILL_HINTS[key]}`),
        '',
        '## OUTPUT FORMAT',
        `{${empty.map(key => `"${key}":"text"`).join(',')}}`,
    ].join('\n');
}

/** Prompt that drafts world notes for a request typed by the user. The reply uses the same "world" shape as the analysis. */
function buildWorldAskPrompt({ request, base, tone, lore, capacity, settings, context = null, nameLang = 'English' }) {
    const words = Math.max(20, Math.round(Number(settings.loreTokens || 300) * 0.6));
    const limit = Math.max(0, Math.min(4, capacity));
    const t = cleanTone(tone);
    const direction = [t.genre ? `Genre: ${t.genre}` : '', t.mood ? `Mood: ${t.mood}` : '', t.avoid ? `Steer away from: ${t.avoid}` : ''].filter(Boolean);
    return [
        '## TASK',
        'The user is building the setting of a roleplay world. Write setting notes that answer the REQUEST.',
        '- Invent freely where the world leaves room, but stay consistent with WORLD SETTING and EXISTING NOTES. Never contradict them.',
        CONTEXT_RULE,
        '- One topic per note. When the REQUEST is about a distinct part of something that already has a note (for example the dormitories of a school), write a NEW note for that part so it can be recalled on its own, and start its name with the parent\'s name.',
        '- Use "is_new": false only to add a short fact that belongs inside an existing note: match that note\'s exact name and put only the new fact in "text".',
        '- Be concrete and playable: how it works day to day, what institution or role runs it, its rules, costs, and consequences. No plot, no scenes, no named individual characters.',
        `- Decide nothing about the player character (${USER_TOKEN}).`,
        ...LORE_KINDS.map(k => `- kind "${k}": ${LORE_KIND_HELP[k]}`),
        `- "name": short, written in ${nameLang} whatever language the REQUEST is in. "aliases": up to three other words the story would use for it, also in ${nameLang}. Inside "text", write proper names in ${nameLang} too.`,
        `- "text": concise, factual English on a single line, at most about ${words} words per note.`,
        `- New notes allowed in this reply: ${limit}. Additions to existing notes do not count toward this limit.`,
        '- If STORY DIRECTION is given, let the details suit that register.',
        '- BANNED ELEMENTS set by the user. Never include anything matching these:',
        String(settings.bans ?? '').trim() || 'None.',
        '',
        '## WORLD SETTING',
        toModel(String(base ?? '').trim()) || 'Not written yet.',
        '',
        '## STORY DIRECTION',
        direction.length ? direction.join('\n') : 'Not set.',
        '',
        ...contextLines(context),
        '## EXISTING NOTES',
        lore.length ? lore.map(n => `### ${n.name} (${n.kind})\n${toModel(oneLine(n.text)).slice(0, 600)}`).join('\n') : 'None yet.',
        '',
        '## REQUEST',
        toModel(String(request ?? '').trim()),
        '',
        '## OUTPUT FORMAT',
        '{"world":[{"kind":"place","name":"short name","aliases":[],"is_new":true,"text":"what is true about it"}]}',
    ].join('\n');
}

// ---------------------------------------------------------------------------
// World Info access
// ---------------------------------------------------------------------------

let wiModule = null;

async function getWiModule() {
    if (wiModule !== null) return wiModule;
    try {
        wiModule = await import('../../../world-info.js');
    } catch (err) {
        console.warn(LOG, 'world-info module import failed, using fallback', err);
        wiModule = false;
    }
    return wiModule;
}

async function createEntry(worldName, data) {
    const mod = await getWiModule();
    if (mod && typeof mod.createWorldInfoEntry === 'function') {
        const entry = mod.createWorldInfoEntry(worldName, data);
        if (entry) return entry;
    }
    let uid = 0;
    for (const k of Object.keys(data.entries)) {
        const n = Number(data.entries[k]?.uid ?? k);
        if (Number.isInteger(n) && n >= uid) uid = n + 1;
    }
    const entry = {
        uid,
        key: [], keysecondary: [], comment: '', content: '',
        constant: false, vectorized: false, selective: true, selectiveLogic: 0,
        addMemo: false, order: 100, position: 0, disable: false, ignoreBudget: false,
        excludeRecursion: false, preventRecursion: false,
        matchPersonaDescription: false, matchCharacterDescription: false,
        matchCharacterPersonality: false, matchCharacterDepthPrompt: false,
        matchScenario: false, matchCreatorNotes: false,
        delayUntilRecursion: 0, probability: 100, useProbability: true, depth: 4,
        outletName: '', group: '', groupOverride: false, groupWeight: 100,
        scanDepth: null, caseSensitive: null, matchWholeWords: null, useGroupScoring: null,
        automationId: '', role: 0, sticky: null, cooldown: null, delay: null, triggers: [],
    };
    data.entries[uid] = entry;
    return entry;
}

function getWorldNames() {
    const ctx = SillyTavern.getContext();
    if (typeof ctx.getWorldInfoNames === 'function') return ctx.getWorldInfoNames();
    return Array.from(document.querySelectorAll('#world_editor_select option'))
        .map(o => o.textContent.trim())
        .filter((n, i) => n && i > 0);
}

async function loadWorld(name) {
    if (!name) return null;
    const data = await SillyTavern.getContext().loadWorldInfo(name);
    if (!data || typeof data.entries !== 'object' || !data.entries) return null;
    return data;
}

async function saveWorld(name, data) {
    const ctx = SillyTavern.getContext();
    await ctx.saveWorldInfo(name, data, true);
    try {
        ctx.reloadWorldInfoEditor?.(name, false);
    } catch (err) {
        console.debug(LOG, 'editor reload skipped', err);
    }
}

function rosterEntries(data) {
    return Object.values(data.entries).filter(e => e && e[TAG] && typeof e[TAG] === 'object' && e[TAG].type !== 'lore' && e[TAG].type !== 'base');
}

function loreEntries(data) {
    return Object.values(data.entries).filter(e => e && e[TAG] && typeof e[TAG] === 'object' && e[TAG].type === 'lore');
}

function readLore(data) {
    return loreEntries(data).map(e => ({
        uid: e.uid,
        name: String(e[TAG].name ?? ''),
        kind: LORE_KINDS.includes(e[TAG].kind) ? e[TAG].kind : 'place',
        keys: Array.isArray(e.key) ? e.key : [],
        text: loreBody(e.content),
        entry: e,
    })).filter(n => n.name);
}

function perWorldList(key, worldName) {
    const s = getSettings();
    if (!Array.isArray(s[key][worldName])) s[key][worldName] = [];
    return s[key][worldName];
}

function loreCapacity(worldName, loreCount) {
    const pendingNew = perWorldList('lorePending', worldName).filter(p => p.target === null).length;
    return Math.max(0, getSettings().loreMax - loreCount - pendingNew);
}

function readRoster(data, tpl) {
    return rosterEntries(data).map(entry => {
        const meta = entry[TAG];
        const sheet = parseSheet(entry.content, tpl);
        const name = String(meta.name || sheet.name || entry.comment || '').trim();
        const aliases = Array.isArray(meta.aliases) ? meta.aliases.map(String) : [];
        const titles = Array.isArray(meta.titles) ? meta.titles.map(String) : [];
        return { entry, name, aliases, titles, sheet };
    }).filter(r => r.name);
}

function entryTitle(name) {
    return `${getSettingsSafe().titlePrefix ?? ''}${name}`;
}

function getSettingsSafe() {
    return globalThis.SillyTavern?.getContext ? getSettings() : { titlePrefix: '', sticky: 0, entryPosition: '0', entryOrder: 100, entryDepth: 4 };
}

/** Keeps the title and the stay-active length of one entry in line with the settings. Returns true when it changed. */
function syncEntry(entry) {
    const s = getSettingsSafe();
    const meta = entry[TAG];
    let changed = false;
    const sticky = s.sticky > 0 ? s.sticky : null;
    const now = entry.sticky ?? null;
    if (!Object.hasOwn(meta, 'sticky')) {
        // First visit of an older entry: remember what it has, change nothing.
        meta.sticky = now;
        changed = true;
    } else if (now === (meta.sticky ?? null) && now !== sticky) {
        entry.sticky = sticky;
        meta.sticky = sticky;
        changed = true;
    }
    const expected = entryTitle(meta.name);
    const current = String(entry.comment ?? '');
    // Only retitle entries whose title is still the one this extension wrote.
    const ours = meta.title !== undefined ? current === meta.title : (current === `${meta.name} (Auto Cast)` || current === '');
    if (ours && current !== expected) { entry.comment = expected; changed = true; }
    if (ours && meta.title !== expected) { meta.title = expected; changed = true; }
    return changed;
}

async function syncAllEntries() {
    const worldName = activeWorld();
    if (!worldName) return;
    const data = await loadWorld(worldName);
    if (!data) return;
    let changed = false;
    for (const entry of rosterEntries(data)) if (syncEntry(entry)) changed = true;
    if (changed) await saveWorld(worldName, data);
}

/** Placement of a brand-new entry, taken from the settings. Existing entries are never moved. */
function placeNewEntry(entry) {
    const s = getSettingsSafe();
    const position = Number(s.entryPosition);
    entry.position = [0, 1, 2, 3, 4].includes(position) ? position : 0;
    const order = Number(s.entryOrder);
    entry.order = Number.isFinite(order) ? order : 100;
    if (entry.position === 4) {
        const depth = Number(s.entryDepth);
        entry.depth = Number.isFinite(depth) && depth >= 0 ? depth : 4;
        entry.role = 0;
    }
}

function blockedFor(worldName) {
    const s = getSettings();
    if (!Array.isArray(s.blocked[worldName])) s.blocked[worldName] = [];
    return s.blocked[worldName];
}

function excludedNames(data) {
    const ctx = SillyTavern.getContext();
    const names = [];
    const add = (n) => {
        const v = String(n ?? '').trim();
        if (v && v.length <= 60 && !names.some(x => sameName(x, v))) names.push(v);
    };
    add(ctx.name1);
    if (ctx.groupId) {
        const group = (ctx.groups ?? []).find(g => g.id == ctx.groupId);
        for (const avatar of group?.members ?? []) {
            add((ctx.characters ?? []).find(c => c.avatar === avatar)?.name);
        }
    } else {
        add(ctx.name2);
    }
    let count = 0;
    for (const e of Object.values(data.entries)) {
        if (!e || e[TAG] || count >= 150) continue;
        const title = String(e.comment ?? '').trim() || String(e.key?.[0] ?? '').trim();
        if (title) { add(title); count++; }
    }
    return names;
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

let busy = false;
let altBusy = false;
let pending = null;
let statusText = '';

function setStatus(text) {
    statusText = text;
    const el = document.getElementById('autocast_status');
    if (el) el.textContent = text;
}

function buildSnapshot(endIdx, { manual = false } = {}) {
    const ctx = SillyTavern.getContext();
    const s = getSettings();
    const chat = ctx.chat ?? [];
    if (!chat.length) return null;
    endIdx = Math.min(endIdx, chat.length - 1);
    const st = getChatState();
    let start = Number.isInteger(st.last) ? st.last + 1 : 0;
    if (start > endIdx) start = manual ? endIdx - s.maxMessages + 1 : endIdx - 2;
    start = Math.max(0, start, endIdx - Math.max(1, s.maxMessages) + 1);
    const lines = [];
    for (let i = start; i <= endIdx; i++) {
        const m = chat[i];
        if (!m || m.is_system || typeof m.mes !== 'string' || !m.mes.trim()) continue;
        lines.push(`${m.is_user ? USER_TOKEN : (m.name || 'Narrator')}: ${m.mes.trim()}`);
    }
    if (!lines.length) return null;
    let text = lines.join('\n\n');
    const limit = 30000;
    if (text.length > limit) text = text.slice(text.length - limit);
    return { text, endIdx, chatId: currentChatId(), worldName: activeWorld() };
}

/** Frees role seats held by characters that no longer have a sheet. Returns true when something was released. */
function releaseMissing(roles, roster) {
    let changed = false;
    for (const r of roles) {
        const kept = r.filledBy.filter(n => roster.some(x => sameName(x.name, n)));
        if (kept.length !== r.filledBy.length) { r.filledBy = kept; changed = true; }
    }
    return changed;
}

let injectionTimer = null;

function scheduleInjection() {
    if (typeof document === 'undefined') return;
    clearTimeout(injectionTimer);
    injectionTimer = setTimeout(() => updateInjection().catch(err => console.error(LOG, err)), 300);
}

/** Refreshes the text this extension adds to the main chat prompt. */
async function updateInjection() {
    const ctx = SillyTavern.getContext();
    if (typeof ctx.setExtensionPrompt !== 'function') return;
    const s = getSettings();
    let text = '';
    let direction = '';
    if (s.enabled && hasChat()) {
        let seatsLeft = s.maxCharacters;
        let data = null;
        if (activeWorld()) {
            try {
                data = await loadWorld(activeWorld());
                if (data) seatsLeft = s.maxCharacters - rosterEntries(data).filter(e => !e.disable).length;
            } catch (err) {
                console.debug(LOG, 'seat count skipped', err);
            }
        }
        text = buildInjection({ roles: chatRoles(), seatsLeft, settings: s });
        direction = buildToneBlock(effectiveTone(data));
    }
    // In-chat system note, four messages up from the end.
    ctx.setExtensionPrompt(MODULE, text, 1, 4, false, 0);
    // The story direction is its own note, so the user can move it closer to the end where it weighs more.
    const depth = Number(s.toneDepth);
    ctx.setExtensionPrompt(`${MODULE}_tone`, direction, 1, Number.isInteger(depth) && depth >= 0 ? depth : 4, false, 0);
}

async function countTokens(text) {
    const str = String(text ?? '');
    if (!str) return 0;
    try {
        const ctx = SillyTavern.getContext();
        if (typeof ctx.getTokenCountAsync === 'function') {
            const n = await ctx.getTokenCountAsync(str, 0);
            if (Number.isFinite(n) && n > 0) return n;
        }
    } catch (err) {
        console.debug(LOG, 'token count failed, estimating', err);
    }
    return Math.ceil(str.length / 4);
}

/** Turns the per-character token limit into a character budget, using this sheet's own tokens-per-character ratio. */
async function charLimitFor(rec) {
    const limit = Number(getSettings().sheetTokens);
    if (!(limit > 0)) return Infinity;
    const text = String(rec.entry.content ?? '');
    if (text.length < 200) return limit * 4;
    const tokens = await countTokens(text);
    return Math.floor(limit * text.length / Math.max(1, tokens));
}

/**
 * Sends one request to the analysis model. With `translate`, the request may go to the profile chosen for translations
 * (sent without that profile's preset and asking for the least reasoning), and it is given up after the time limit.
 * With `light`, a small job goes to the analysis profile the same lean way; without a profile it runs like any other request.
 */
async function callModel(system, user, maxTokens = null, { translate = false, light = false } = {}) {
    const ctx = SillyTavern.getContext();
    const s = getSettings();
    const limit = maxTokens ?? s.maxTokens;
    const profiles = ctx.extensionSettings.connectionManager?.profiles ?? [];
    const own = translate && s.trProfileId && profiles.some(p => p.id === s.trProfileId) ? s.trProfileId : '';
    const profileId = own || s.profileId;
    const lean = !!own || (light && !!profileId);
    const abort = translate ? new AbortController() : null;
    const run = async () => {
        if (profileId) {
            if (!profiles.some(p => p.id === profileId)) {
                throw new Error('선택한 연결 프로필을 찾을 수 없어요. 설정에서 다시 골라 주세요.');
            }
            const res = await ctx.ConnectionManagerRequestService.sendRequest(
                profileId,
                [{ role: 'system', content: system }, { role: 'user', content: user }],
                limit,
                { stream: false, extractData: true, includePreset: !lean, includeInstruct: true, signal: abort?.signal ?? null },
                lean ? { reasoning_effort: 'min', include_reasoning: false } : {},
            );
            return typeof res === 'string' ? res : String(res?.content ?? '');
        }
        return await ctx.generateRaw({ systemPrompt: system, prompt: user, responseLength: limit, trimNames: false });
    };
    if (!translate) return await run();
    const seconds = Math.max(10, Number(s.trTimeout) || 90);
    let timer = null;
    try {
        return await Promise.race([
            run(),
            new Promise((_, reject) => {
                timer = setTimeout(() => {
                    abort.abort();
                    reject(new Error(`번역이 ${seconds}초 안에 끝나지 않아서 멈췄어요. 번역용 연결 프로필을 따로 고르거나 제한 시간을 늘려 보세요.`));
                }, seconds * 1000);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/** Applies a parsed model reply to the world data. Returns a summary. */
async function applyResult(result, { data, worldName, tpl, roster, excluded, blocked, settings, charLimitFor, roles = [] }) {
    const summary = { added: [], lines: 0, skippedFull: 0, capped: 0, changed: false, cast: [], seeded: 0, revealed: 0 };
    const openRoleSeats = () => roles.reduce((n, r) => n + openCount(r), 0);
    const chars = Array.isArray(result?.characters) ? result.characters : [];
    let slots = Math.max(0, settings.maxCharacters - roster.length);

    for (const c of chars) {
        const name = oneLine(c?.name);
        if (!name || name.length > 80) continue;
        const aliases = (Array.isArray(c.aliases) ? c.aliases : []).map(oneLine).filter(a => a && a.length <= 60);
        const names = [name, ...aliases];
        let rec = roster.find(r => names.some(n => sameName(n, r.name) || r.aliases.some(a => sameName(a, n))));
        let isNew = false;
        const wantedRole = roles.find(r => r.id === c?.role && openCount(r) > 0) ?? null;

        if (!rec) {
            if (c.meets_criteria === false) continue;
            if (names.some(n => excluded.some(x => sameName(x, n)) || blocked.some(x => sameName(x, n)))) continue;
            // Seats for open cast roles are held back from characters who fill no role.
            if (slots <= 0 || (!wantedRole && slots - openRoleSeats() <= 0)) { summary.skippedFull++; continue; }
            const entry = await createEntry(worldName, data);
            if (!entry) continue;
            entry[TAG] = { v: 1, name, aliases: [], titles: [] };
            entry.comment = '';
            entry.addMemo = true;
            placeNewEntry(entry);
            entry.sticky = settings.sticky > 0 ? settings.sticky : (getSettingsSafe().sticky > 0 ? getSettingsSafe().sticky : null);
            entry[TAG].sticky = entry.sticky;
            syncEntry(entry);
            const sheet = emptySheet();
            setNameField(sheet, tpl, name);
            rec = { entry, name, aliases: [], titles: [], sheet };
            roster.push(rec);
            slots--;
            isNew = true;
            summary.added.push(name);
        }

        if (wantedRole && !roleOf(roles, rec.name)) {
            wantedRole.filledBy.push(rec.name);
            summary.cast.push(`${wantedRole.label}: ${rec.name}`);
        }

        let changed = isNew;
        for (const a of aliases) {
            if (!sameName(a, rec.name) && !rec.aliases.some(x => sameName(x, a)) && rec.aliases.length < 8) {
                rec.aliases.push(a);
                changed = true;
            }
        }

        if (!Array.isArray(rec.titles)) rec.titles = [];
        const titles = (Array.isArray(c.titles) ? c.titles : []).map(oneLine).filter(t => t.length >= 2 && t.length <= 30);
        for (const t of titles) {
            const known = sameName(t, rec.name) || rec.aliases.some(x => sameName(x, t)) || rec.titles.some(x => sameName(x, t));
            if (!known && rec.titles.length < 4) {
                rec.titles.push(t);
                changed = true;
            }
        }

        const updates = Array.isArray(c.updates) ? c.updates : [];
        const opts = { updateMode: settings.updateMode, listCap: settings.listCap, freeCap: settings.freeCap };
        const limit = charLimitFor ? await charLimitFor(rec) : Infinity;
        // Items that pile up (list and free) must fit the per-character size limit; single fields always may be filled.
        const tryApply = (u) => {
            const backup = structuredClone(rec.sheet);
            const kind = applyUpdate(rec.sheet, tpl, u, opts);
            if (!kind) return;
            if (kind !== 'single' && renderSheet(rec.name, rec.sheet, tpl).length > limit) {
                rec.sheet = backup;
                summary.capped++;
                return;
            }
            summary.lines++;
            changed = true;
        };
        for (const u of updates) tryApply(u);
        // Hidden seeds: drop the ones the story has revealed, plant new ones only where none are left.
        if (!Array.isArray(rec.sheet.seeds)) rec.sheet.seeds = [];
        const revealedNow = (Array.isArray(c.revealed) ? c.revealed : []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= rec.sheet.seeds.length);
        if (revealedNow.length) {
            rec.sheet.seeds = rec.sheet.seeds.filter((_, i) => !revealedNow.includes(i + 1));
            summary.revealed += revealedNow.length;
            changed = true;
        } else if (settings.seeds && !rec.sheet.seeds.length && rec.wantSeeds) {
            const fresh = (Array.isArray(c.seeds) ? c.seeds : []).map(x => oneLine(fromModel(x)).replace(/^-\s*/, '')).filter(x => x.length >= 8 && x.length <= 300).slice(0, SEED_MAX);
            if (fresh.length) {
                rec.sheet.seeds = fresh;
                rec.entry[TAG].seedRoll = 'done';
                summary.seeded++;
                changed = true;
            }
        }

        if (changed) {
            Object.assign(rec.entry[TAG], { v: 1, name: rec.name, aliases: rec.aliases, titles: rec.titles });
            rec.entry.content = renderSheet(rec.name, rec.sheet, tpl);
            // Keywords the user edited by hand are left alone.
            if (!rec.entry[TAG].keysLocked) {
                rec.entry.key = buildKeys(rec.name, [...rec.aliases, ...rec.titles], Array.isArray(rec.entry.key) ? rec.entry.key : []);
            }
            summary.changed = true;
        }
    }
    return summary;
}

async function analyze(snapshot, { manual = false } = {}) {
    const s = getSettings();
    if (!snapshot) {
        if (manual) toastr.info('분석할 새 메시지가 없어요.', 'Auto Cast');
        return;
    }
    if (busy) {
        if (manual) toastr.info('이미 분석 중이에요.', 'Auto Cast');
        else pending = snapshot;
        return;
    }
    busy = true;
    setStatus('분석 중…');
    try {
        const worldName = snapshot.worldName;
        if (!worldName) throw new Error('기록할 월드인포가 없어요. 봇에 연결하거나 설정에서 골라 주세요.');
        const data = await loadWorld(worldName);
        if (!data) throw new Error(`월드인포 "${worldName}"을(를) 불러올 수 없어요.`);
        const tpl = parseTemplate(s.template);
        if (!tpl.length) throw new Error('시트 양식이 비어 있어요.');

        // A character whose entry the user switched off in World Info is left alone: no updates, no seat taken,
        // and its names are passed as excluded so that no second sheet is started for it.
        const everyone = readRoster(data, tpl);
        const roster = everyone.filter(r => !r.entry.disable);
        const switchedOff = everyone.filter(r => r.entry.disable);
        let synced = false;
        for (const r of everyone) if (syncEntry(r.entry)) synced = true;
        // Not everyone carries a secret: each character is rolled once, when their sheet has enough on it.
        for (const r of roster) {
            r.wantSeeds = false;
            if (!s.seeds || r.sheet.seeds.length) continue;
            const meta = r.entry[TAG];
            if (!meta.seedRoll && progressOf(r.sheet, tpl).filled >= Math.max(1, Number(s.seedMinLines) || 6)) {
                meta.seedRoll = Math.random() * 100 < Number(s.seedChance) ? 'yes' : 'no';
                synced = true;
            }
            r.wantSeeds = meta.seedRoll === 'yes' || meta.seedRoll === 'force';
        }
        for (const r of roster) r.full = s.sheetTokens > 0 && (await countTokens(r.entry.content)) >= s.sheetTokens;
        const excluded = excludedNames(data);
        for (const name of switchedOff.flatMap(r => [r.name, ...r.aliases])) {
            if (name && !excluded.some(x => sameName(x, name))) excluded.push(name);
        }
        const blocked = [...blockedFor(worldName)];
        const slots = Math.max(0, s.maxCharacters - roster.length);
        const sameChat = currentChatId() === snapshot.chatId;
        const roles = sameChat ? chatRoles() : [];
        const releasedAny = releaseMissing(roles, everyone);
        const lore = readLore(data);
        const lorePending = perWorldList('lorePending', worldName);
        const loreDismissed = perWorldList('loreDismissed', worldName);
        const loreRoom = loreCapacity(worldName, lore.length);
        const loreLines = buildLoreLines({ settings: s, lore, dismissed: loreDismissed, capacity: loreRoom });
        const prompt = buildPrompt({ tpl, roster, roles, loreLines, excerpt: snapshot.text, excluded, blocked, slots, settings: s, playerName: String(SillyTavern.getContext().name1 ?? '').trim() });

        const raw = await callModel(SYSTEM_PROMPT, prompt);
        let result;
        try {
            result = extractJson(raw);
        } catch (err) {
            console.warn(LOG, 'unparseable reply:', raw);
            throw new Error('분석 결과를 읽지 못했어요. (모델이 JSON이 아닌 답을 보냄)');
        }

        const summary = await applyResult(result, { data, worldName, tpl, roster, excluded, blocked, settings: s, charLimitFor, roles });
        if (summary.changed || synced) await saveWorld(worldName, data);
        if ((summary.cast.length || releasedAny) && currentChatId() === snapshot.chatId) saveChatState();
        let proposed = 0;
        if (loreLines.length) {
            const taken = [...excluded, ...roster.map(r => r.name), ...roster.flatMap(r => r.aliases)];
            const fresh = collectLore(result, { settings: s, lore, pending: lorePending, dismissed: loreDismissed, taken, capacity: loreRoom });
            for (const p of fresh) lorePending.push({ id: `w${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`, ...p });
            proposed = fresh.length;
            if (proposed) saveSettings();
        }

        if (currentChatId() === snapshot.chatId) {
            const st = getChatState();
            st.last = Math.max(Number.isInteger(st.last) ? st.last : -1, snapshot.endIdx);
            st.turns = 0;
            saveChatState();
        }

        const parts = [];
        if (summary.added.length) parts.push(`새 인물: ${summary.added.join(', ')}`);
        if (summary.cast.length) parts.push(`배역 채움: ${summary.cast.join(', ')}`);
        if (summary.lines) parts.push(`${summary.lines}줄 기록`);
        if (summary.seeded) parts.push(`숨은 설정 ${summary.seeded}명에게 심음`);
        if (summary.revealed) parts.push(`숨은 설정 ${summary.revealed}개 드러남`);
        if (proposed) parts.push(`세계 기록 제안 ${proposed}개가 승인을 기다려요`);
        if (summary.skippedFull) parts.push(`정원 초과로 ${summary.skippedFull}명 건너뜀`);
        if (summary.capped) parts.push(`토큰 상한으로 ${summary.capped}줄 건너뜀`);
        try {
            await ensureAltKeys(worldName);
        } catch (err) {
            console.warn(LOG, 'second-language keywords skipped', err);
        }
        const msg = parts.length ? parts.join(' · ') : '새로 기록할 내용 없음';
        setStatus(`마지막 분석: ${msg}`);
        if (manual || (s.notify && (summary.added.length || summary.lines || summary.cast.length || proposed))) toastr.info(msg, 'Auto Cast');
    } catch (err) {
        console.error(LOG, err);
        const msg = err?.message ? String(err.message) : '알 수 없는 오류';
        setStatus(`분석 실패: ${msg}`);
        toastr.warning(msg, 'Auto Cast 분석 실패');
    } finally {
        busy = false;
        refreshRoster();
        refreshLore();
        scheduleInjection();
    }
}

function runPending() {
    if (!pending || busy) return;
    const snap = pending;
    pending = null;
    if (snap.chatId !== currentChatId()) return;
    analyze(snap).catch(err => console.error(LOG, err));
}

function onMessageSent(messageId) {
    const s = getSettings();
    if (!s.enabled || s.mode === 'manual') return;
    const st = getChatState();
    st.turns = (Number.isInteger(st.turns) ? st.turns : 0) + 1;
    saveChatState();
    if (s.mode === 'interval' && st.turns < Math.max(1, s.interval)) return;
    if (!activeWorld()) {
        setStatus('기록할 월드인포가 없어서 분석을 건너뛰었어요.');
        return;
    }
    const idx = Number.isInteger(messageId) ? messageId : (SillyTavern.getContext().chat.length - 1);
    const snapshot = buildSnapshot(idx);
    if (!snapshot) return;
    if (s.profileId) {
        // A separate connection profile does not touch the main request, so start right away.
        analyze(snapshot).catch(err => console.error(LOG, err));
    } else {
        // Same model as the chat: wait until the reply has finished.
        pending = snapshot;
    }
}

function onGenerationFinished() {
    if (pending) setTimeout(runPending, 800);
}

function analyzeNow() {
    const s = getSettings();
    if (!activeWorld()) {
        toastr.warning('이 봇에 연결된 월드인포가 없어요. 봇에 연결하거나 설정에서 골라 주세요.', 'Auto Cast');
        return;
    }
    const chat = SillyTavern.getContext().chat ?? [];
    pending = null;
    analyze(buildSnapshot(chat.length - 1, { manual: true }), { manual: true }).catch(err => console.error(LOG, err));
}

// ---------------------------------------------------------------------------
// UI: one window opened from the wand menu
// ---------------------------------------------------------------------------

function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children) if (c) node.append(c);
    return node;
}

/** On/off switch built from plain elements, so page-wide checkbox styling cannot reshape it. */
function switchEl(checked, onChange) {
    const node = el('div', { class: 'ac-switch', role: 'switch', tabindex: '0', 'aria-checked': checked ? 'true' : 'false' }, [el('span', { class: 'ac-knob' })]);
    const api = {
        get: () => node.getAttribute('aria-checked') === 'true',
        set: (v) => node.setAttribute('aria-checked', v ? 'true' : 'false'),
    };
    const flip = () => { api.set(!api.get()); onChange(api.get(), api); };
    node.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); flip(); });
    node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    return node;
}

/** A label that also flips the switch it holds when its text is tapped. */
function switchLabel(cls, text, sw) {
    const label = el('div', { class: cls }, [el('span', { text }), sw]);
    label.addEventListener('click', () => sw.click());
    return label;
}

function button(label, onclick, variant = '') {
    return el('div', {
        class: `ac-btn ${variant}`.trim(), role: 'button', tabindex: '0', text: label,
        onclick,
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onclick(e); } },
    });
}

/** Header switch that pauses or resumes the whole extension. It drives the same setting as the switch in the settings tab. */
function pauseControl() {
    const on = !!getSettings().enabled;
    const sw = switchEl(on, (value) => {
        getSettings().enabled = value;
        saveSettings();
        renderWindow();
    });
    sw.setAttribute('aria-label', '확장 작동');
    return switchLabel(`ac-pause${on ? '' : ' is-paused'}`, on ? '작동 중' : '멈춤', sw);
}

function newRoleDraft() {
    return { label: '', note: '', count: 1, typedLabel: '', typedNote: '', reviewedLabel: '', reviewedNote: '', review: false, busy: false };
}

const ui = { overlay: null, tab: 'cast', editor: null, seedShown: new Set(), seedKo: new Set(), seedBusy: new Set(), unfolded: new Set(), roleDraft: newRoleDraft(), wb: null, ask: '', askBusy: false, addBusy: false, loreDraft: { kind: 'place', name: '', text: '' }, koBusy: false, koAgain: false, koTried: '', koFailed: '', koState: '', alignBusy: false, swap: { from: '', to: '' }, swapBusy: false, loreStale: false };

const TABS = [['cast', '인물'], ['roles', '배역'], ['lore', '세계'], ['settings', '설정'], ['template', '시트 양식']];

function sectionFill(sheet, sec) {
    const store = sheet.sections[norm(sec.title)];
    if (!store) return 0;
    if (!sec.fields.length) return store.free.length ? 1 : 0;
    let filled = 0;
    for (const f of sec.fields) {
        const v = store.fields[norm(f.label)];
        if (Array.isArray(v) ? v.length : v) filled++;
    }
    return filled / sec.fields.length;
}

function openWindow() {
    if (ui.overlay) return;
    ui.editor = null;
    const overlay = el('div', { id: 'autocast_overlay', 'data-bl-native-ext-colors': true });
    overlay.addEventListener('pointerdown', (e) => {
        if (e.target === overlay && !ui.editor) closeWindow();
    });
    document.body.append(overlay);
    ui.overlay = overlay;
    document.addEventListener('keydown', onWindowKey, true);
    renderWindow();
}

function closeWindow() {
    document.removeEventListener('keydown', onWindowKey, true);
    ui.overlay?.remove();
    ui.overlay = null;
    ui.editor = null;
}

function onWindowKey(e) {
    if (e.key !== 'Escape' || !ui.overlay) return;
    if (document.querySelector('dialog[open]')) return;
    e.stopPropagation();
    if (ui.editor) { ui.editor = null; renderWindow(); } else closeWindow();
}

function renderWindow() {
    if (!ui.overlay) return;
    // Redrawing must not throw the reader back to the top of the page they are on.
    const viewKey = ui.editor ? `${ui.editor.mode}:${ui.editor.uid}` : `tab:${ui.tab}`;
    const before = ui.overlay.querySelector('.ac-body');
    const keepScroll = before && ui.viewKey === viewKey ? before.scrollTop : 0;
    ui.viewKey = viewKey;
    const restoreScroll = () => {
        const now = ui.overlay?.querySelector('.ac-body');
        if (now && keepScroll) now.scrollTop = keepScroll;
    };
    const s = getSettings();
    const panel = el('div', { class: 'ac-panel', role: 'dialog', 'aria-label': 'Auto Cast' });

    if (ui.editor) {
        panel.append(...(ui.editor.mode === 'form' ? renderForm() : renderEditor()));
        ui.overlay.replaceChildren(panel);
        restoreScroll();
        return;
    }

    panel.append(
        el('div', { class: 'ac-head' }, [
            el('div', { class: 'ac-head-text' }, [
                el('div', { class: 'ac-title', text: 'Auto Cast' }),
                el('div', { class: 'ac-sub', text: activeWorld() ? `기록하는 곳: ${activeWorld()}${s['worldName'] ? '' : ' (자동)'}` : '기록할 월드인포가 아직 없어요' }),
            ]),
            pauseControl(),
            el('div', { class: 'ac-x', role: 'button', tabindex: '0', title: '닫기', 'aria-label': '닫기', onclick: closeWindow, text: '\u2715' }),
        ]),
        el('div', { class: 'ac-tabs', role: 'tablist' }, TABS.map(([id, label]) => el('div', {
            class: `ac-tab${ui.tab === id ? ' is-on' : ''}`, role: 'tab', tabindex: '0', text: label,
            'aria-selected': ui.tab === id ? 'true' : 'false',
            onclick: () => { ui.tab = id; renderWindow(); },
        }))),
    );

    const body = el('div', { class: 'ac-body' });
    if (ui.tab === 'cast') renderCastTab(body);
    else if (ui.tab === 'roles') renderRolesTab(body);
    else if (ui.tab === 'lore') renderLoreTab(body);
    else if (ui.tab === 'settings') renderSettingsTab(body);
    else renderTemplateTab(body);
    panel.append(body);
    ui.overlay.replaceChildren(panel);
    restoreScroll();
    if (ui.tab === 'cast') refreshRoster();
    if (ui.tab === 'lore') { refreshBase(); refreshLore(); }
}

// ----- Cast tab -----

function renderCastTab(body) {
    body.append(
        el('div', { class: 'ac-run' }, [
            el('div', { id: 'autocast_status', class: 'ac-status', text: statusText || '아직 분석한 적이 없어요' }),
            button('지금 분석', analyzeNow, 'is-primary'),
        ]),
        el('div', { class: 'ac-seats', id: 'autocast_seats' }),
        el('div', { class: 'ac-list', id: 'autocast_roster' }),
        el('div', { id: 'autocast_blocked_wrap', class: 'ac-blocked' }),
    );
}

function renderSeats(count, max) {
    const box = document.getElementById('autocast_seats');
    if (!box) return;
    const kids = [el('span', { class: 'ac-seats-label', text: '정원' })];
    if (max <= 16) {
        const dots = el('span', { class: 'ac-dots', 'aria-hidden': 'true' });
        for (let i = 0; i < max; i++) dots.append(el('i', { class: i < count ? 'is-on' : '' }));
        kids.push(dots);
    }
    kids.push(el('span', { class: 'ac-seats-num', text: `${count} / ${max}명` }));
    box.replaceChildren(...kids);
}

let rosterToken = 0;

async function refreshRoster() {
    const box = document.getElementById('autocast_roster');
    const blockedWrap = document.getElementById('autocast_blocked_wrap');
    if (!ui.overlay || !box || !blockedWrap) return;
    const s = getSettings();
    const token = ++rosterToken;
    const worldName = activeWorld();

    const blocked = worldName ? blockedFor(worldName) : [];
    blockedWrap.replaceChildren();
    if (blocked.length) {
        blockedWrap.append(
            el('div', { class: 'ac-group-title', text: '차단한 인물' }),
            el('div', { class: 'ac-hint', text: '이름을 누르면 차단이 풀려요.' }),
            el('div', { class: 'ac-chips' }, blocked.map(name => el('div', {
                class: 'ac-chip', role: 'button', tabindex: '0',
                onclick: () => {
                    const list = blockedFor(worldName);
                    const i = list.findIndex(x => sameName(x, name));
                    if (i >= 0) list.splice(i, 1);
                    saveSettings();
                    refreshRoster();
                },
            }, [el('span', { text: name }), el('span', { class: 'ac-chip-x', text: '\u2715', 'aria-hidden': 'true' })]))),
        );
    }

    const empty = (text, action) => {
        renderSeats(0, s.maxCharacters);
        box.replaceChildren(el('div', { class: 'ac-empty' }, [el('div', { text }), action]));
    };
    if (!worldName) {
        empty('이 봇에 연결된 월드인포가 없어요. 봇에 월드인포를 연결하거나 설정에서 직접 골라 주세요.', button('설정에서 고르기', () => { ui.tab = 'settings'; renderWindow(); }));
        return;
    }
    let data = null;
    try {
        data = await loadWorld(worldName);
    } catch (err) {
        console.warn(LOG, err);
    }
    if (token !== rosterToken) return;
    if (!data) {
        empty(`월드인포 "${worldName}"을(를) 불러오지 못했어요. 이름이 바뀌었거나 삭제됐는지 확인해 주세요.`, button('설정에서 다시 고르기', () => { ui.tab = 'settings'; renderWindow(); }));
        return;
    }
    const tpl = parseTemplate(s.template);
    const roster = readRoster(data, tpl);
    if (!roster.length) {
        empty('아직 기록된 인물이 없어요. 채팅에서 이름 있는 인물을 만나면 여기에 나타나요.');
        return;
    }
    const tokens = await Promise.all(roster.map(r => countTokens(r.entry.content)));
    if (token !== rosterToken) return;
    const roles = hasChat() ? chatRoles() : [];
    if (roles.length && releaseMissing(roles, roster)) saveChatState();
    renderSeats(roster.filter(r => !r.entry.disable).length, s.maxCharacters);
    box.replaceChildren(...roster.map((r, i) => {
        const p = progressOf(r.sheet, tpl);
        const strip = el('div', { class: 'ac-strip', title: '섹션별로 채워진 정도' }, tpl.map(sec => {
            const seg = el('i', { title: sec.title }, [el('b')]);
            seg.firstChild.style.width = `${Math.round(sectionFill(r.sheet, sec) * 100)}%`;
            return seg;
        }));
        const full = s.sheetTokens > 0 && tokens[i] >= s.sheetTokens;
        return el('div', { class: `ac-row${r.entry.disable ? ' is-off' : ''}` }, [
            el('div', { class: 'ac-row-head' }, [
                el('div', { class: 'ac-name', text: r.name }),
                r.entry.disable ? el('div', { class: 'ac-tag is-off', title: '월드인포에서 꺼 둔 항목이에요. 채팅에 들어가지 않고, 새로 기록하지도 않아요.', text: '꺼짐' }) : null,
                roleOf(roles, r.name) ? el('div', { class: 'ac-tag', text: roleOf(roles, r.name).shown || roleOf(roles, r.name).label }) : null,
                el('div', { class: `ac-count${full ? ' is-full' : ''}`, text: `${tokens[i].toLocaleString()} / ${Number(s.sheetTokens).toLocaleString()} 토큰` }),
            ]),
            strip,
            switchLabel('ac-label ac-always', '항상 넣기 (파란불)', alwaysSwitch(worldName, r.entry)),
            seedBox(worldName, r),
            el('div', { class: 'ac-row-foot' }, [
                el('div', { class: 'ac-lines', text: `${p.total}줄 중 ${p.filled}줄 채움` }),
                el('div', { class: 'ac-actions' }, [
                    button('보기·수정', () => openSheetEditor(worldName, r.entry.uid).catch(reportFormError)),
                    button('삭제', () => removeCharacter(worldName, r.entry.uid, false)),
                    button('차단', () => removeCharacter(worldName, r.entry.uid, true)),
                ]),
            ]),
        ]);
    }));
}

function seedBox(worldName, r) {
    const seeds = r.sheet.seeds ?? [];
    const s = getSettings();
    if (!seeds.length) {
        if (!s.seeds) return null;
        const roll = r.entry[TAG].seedRoll;
        const waiting = roll === 'yes' || roll === 'force';
        const text = waiting ? '다음 분석 때 숨은 설정을 심어요'
            : roll === 'no' ? '숨은 설정이 없는 인물이에요'
                : roll === 'done' ? '숨은 설정이 모두 드러났어요'
                    : '숨은 설정을 줄지 아직 정하지 않았어요';
        return el('div', { class: 'ac-seedbox' }, [el('div', { class: 'ac-row-foot' }, [
            el('div', { class: 'ac-lines', text }),
            el('div', { class: 'ac-actions' }, [
                waiting
                    ? button('심지 않기', () => setSeedRoll(worldName, r.entry.uid, 'no').catch(err => console.error(LOG, err)))
                    : button('심기', () => setSeedRoll(worldName, r.entry.uid, 'force').catch(err => console.error(LOG, err))),
            ]),
        ])]);
    }
    const uid = r.entry.uid;
    const hide = !!s.seedSpoiler;
    const shown = !hide || ui.seedShown.has(uid);
    const meta = r.entry[TAG];
    const tr = meta.trLang === s.viewLang && meta.tr && typeof meta.tr === 'object' ? meta.tr : {};
    const ko = ui.seedKo.has(uid);
    return el('div', { class: 'ac-seedbox' }, [
        el('div', { class: 'ac-row-foot' }, [
            el('div', { class: 'ac-lines', text: `숨은 설정 ${seeds.length}개` }),
            el('div', { class: 'ac-actions' }, [
                hide ? button(shown ? '가리기' : '보기', () => {
                    if (ui.seedShown.has(uid)) ui.seedShown.delete(uid); else ui.seedShown.add(uid);
                    refreshRoster();
                }) : null,
                shown ? button(ui.seedBusy.has(uid) ? '옮기는 중…' : (ko ? '원문만' : '한글로'), (e) => {
                    if (ui.seedBusy.has(uid)) return;
                    if (ko) { ui.seedKo.delete(uid); refreshRoster(); return; }
                    // Show right on the button that work has started, and ignore further taps until it ends.
                    ui.seedBusy.add(uid);
                    const btn = e?.currentTarget;
                    if (btn) { btn.textContent = '옮기는 중…'; btn.classList.add('is-busy'); }
                    translateSeeds(worldName, uid)
                        .catch(err => {
                            console.error(LOG, err);
                            setStatus('');
                            toastr.warning(err?.message ? String(err.message) : '옮기지 못했어요.', 'Auto Cast');
                        })
                        .finally(() => { ui.seedBusy.delete(uid); refreshRoster(); });
                }, ui.seedBusy.has(uid) ? 'is-busy' : '') : null,
                button('비우기', () => clearSeeds(worldName, uid).catch(err => console.error(LOG, err))),
            ]),
        ]),
        shown ? el('ul', { class: 'ac-seeds' }, seeds.map(x => el('li', {}, [
            el('div', { text: x }),
            ko && tr[oneLine(x)] ? el('div', { class: 'ac-ko', text: tr[oneLine(x)] }) : null,
        ]))) : null,
    ]);
}

async function setSeedRoll(worldName, uid, value) {
    const data = await loadWorld(worldName);
    const target = data?.entries?.[uid];
    if (!target || !target[TAG]) return;
    target[TAG].seedRoll = value;
    await saveWorld(worldName, data);
    refreshRoster();
}

/** Translates one character's hidden seeds for reading and keeps the result with the entry. */
async function translateSeeds(worldName, uid) {
    const s = getSettings();
    const data = await loadWorld(worldName);
    const entry = data?.entries?.[uid];
    if (!entry || !entry[TAG]) return;
    const meta = entry[TAG];
    const tr = meta.trLang === s.viewLang && meta.tr && typeof meta.tr === 'object' ? { ...meta.tr } : {};
    const seeds = parseSheet(entry.content, parseTemplate(s.template)).seeds.map(oneLine).filter(Boolean);
    const missing = seeds.filter(x => !tr[x] && !hasForeign(x));
    if (missing.length) {
        setStatus('숨은 설정을 한글로 옮기는 중…');
        const result = await translateBatch(missing, { toEnglish: false });
        missing.forEach((x, i) => { if (result[i]) tr[x] = result[i]; });
        const fresh = await loadWorld(worldName);
        const target = fresh?.entries?.[uid];
        if (target && target[TAG]) {
            target[TAG].tr = tr;
            target[TAG].trLang = s.viewLang;
            await saveWorld(worldName, fresh);
        }
        setStatus('숨은 설정을 한글로 옮겼어요.');
    }
    ui.seedKo.add(uid);
    refreshRoster();
}

async function clearSeeds(worldName, uid) {
    const ctx = SillyTavern.getContext();
    const ok = await ctx.Popup.show.confirm('숨은 설정 비우기', getSettings().seeds
        ? '이 인물의 숨은 설정을 지울까요? 다음 분석 때 새로 정해져요.'
        : '이 인물의 숨은 설정을 지울까요?');
    if (ok !== ctx.POPUP_RESULT.AFFIRMATIVE) return;
    const data = await loadWorld(worldName);
    const target = data?.entries?.[uid];
    if (!target || !target[TAG]) return;
    target.content = splitSeeds(target.content).body;
    target[TAG].seedRoll = getSettings().seeds ? 'force' : 'no';
    await saveWorld(worldName, data);
    refreshRoster();
}

function alwaysSwitch(worldName, entry) {
    return switchEl(!!entry.constant, async (value, api) => {
        try {
            const data = await loadWorld(worldName);
            const target = data?.entries?.[entry.uid];
            if (!target || !target[TAG]) throw new Error('entry is gone');
            target.constant = value;
            await saveWorld(worldName, data);
        } catch (err) {
            console.error(LOG, err);
            api.set(!value);
            toastr.warning('바꾸지 못했어요. 월드인포를 다시 확인해 주세요.', 'Auto Cast');
        }
    });
}

async function removeCharacter(worldName, uid, block) {
    const ctx = SillyTavern.getContext();
    const data = await loadWorld(worldName);
    const entry = data?.entries?.[uid];
    if (!entry || !entry[TAG]) return;
    const name = entry[TAG].name;
    const question = block
        ? `"${name}"의 시트를 삭제하고, 다시 기록되지 않게 차단할까요?`
        : `"${name}"의 시트를 삭제할까요? 나중에 다시 등장하면 새로 기록될 수 있어요.`;
    const ok = await ctx.Popup.show.confirm(block ? '인물 차단' : '인물 삭제', question);
    if (ok !== ctx.POPUP_RESULT.AFFIRMATIVE) return;
    if (block) {
        const list = blockedFor(worldName);
        for (const n of [name, ...(Array.isArray(entry[TAG].aliases) ? entry[TAG].aliases : [])]) {
            if (n && !list.some(x => sameName(x, n))) list.push(n);
        }
        saveSettings();
    }
    delete data.entries[uid];
    await saveWorld(worldName, data);
    refreshRoster();
}

// ----- Translation (for reading and for writing in the user's own language) -----

const NON_LATIN_RE = /[^\p{Script=Latin}\P{L}]/u;
const TRANSLATOR_SYSTEM = 'You are a precise translator for the character notes of a roleplay story. You reply with one JSON object and nothing else.';

/** True when the text holds letters outside the Latin script, ignoring quoted speech. */
function hasForeign(text) {
    const bare = String(text ?? '').replace(/"[^"]*"|“[^”]*”/g, '').replace(/\{\{user\}\}/gi, '');
    return NON_LATIN_RE.test(bare);
}

function buildTranslatePrompt(items, { toEnglish, lang }) {
    return [
        toEnglish
            ? 'Translate each item of the JSON array below into English for a character sheet: concise, third person, present tense, one line each.'
            : `Translate each item of the JSON array below into natural ${lang}.`,
        '- Keep the meaning exact. Do not add, drop, or soften anything.',
        `- Leave the token ${USER_TOKEN} unchanged, and keep proper names as they are written.`,
        toEnglish
            ? '- Leave text inside double quotes exactly as written.'
            : `- Leave text inside double quotes unchanged when it is already in ${lang}.`,
        '- Reply as {"t":["...","..."]} with exactly the same number of items, in the same order.',
        '',
        JSON.stringify(items.map(toModel)),
    ].join('\n');
}

async function translateBatch(items, { toEnglish }) {
    const s = getSettings();
    const lang = String(s.viewLang || 'Korean').trim() || 'Korean';
    const out = [];
    let chunk = [];
    let size = 0;
    const flush = async () => {
        if (!chunk.length) return;
        const raw = await callModel(TRANSLATOR_SYSTEM, buildTranslatePrompt(chunk, { toEnglish, lang }), Math.min(8000, Math.max(Number(s.maxTokens) || 2000, 800 + size)), { translate: true });
        let arr = null;
        try {
            arr = extractJson(raw)?.t;
        } catch (err) {
            console.warn(LOG, 'unparseable translation:', raw);
        }
        if (!Array.isArray(arr) || arr.length !== chunk.length) throw new Error('번역 결과를 읽지 못했어요. 다시 시도해 주세요.');
        out.push(...arr.map(x => oneLine(fromModel(x))));
        chunk = [];
        size = 0;
    };
    for (const item of items) {
        chunk.push(item);
        size += item.length;
        if (chunk.length >= 30 || size >= 5000) await flush();
    }
    await flush();
    return out;
}

// ----- Sheet form (read and edit one character, field by field) -----

async function openSheetEditor(worldName, uid) {
    const data = await loadWorld(worldName);
    const entry = data?.entries?.[uid];
    if (!entry || !entry[TAG]) return;
    if (entry[TAG].type === 'lore') return openRawEditor(worldName, uid);
    const s = getSettings();
    const meta = entry[TAG];
    const tpl = parseTemplate(s.template);
    const sheet = parseSheet(entry.content, tpl);
    const keys = (Array.isArray(entry.key) ? entry.key : []).join(', ');
    ui.editor = {
        mode: 'form', worldName, uid, tpl, sheet,
        name: meta.name, keys, keysBefore: keys,
        tr: meta.trLang === s.viewLang && meta.tr && typeof meta.tr === 'object' ? { ...meta.tr } : {},
        typed: new Map(), reviewed: new Set(), open: new Set(),
        showKo: !!s.showKo, hideSeeds: !!s.seedSpoiler && sheet.seeds.length > 0,
        busy: '', needsReview: false,
    };
    renderWindow();
    if (ui.editor.showKo) ensureTranslations().catch(reportFormError);
}

function reportFormError(err) {
    console.error(LOG, err);
    if (ui.editor) { ui.editor.busy = ''; renderWindow(); }
    toastr.warning(err?.message ? String(err.message) : '처리하지 못했어요.', 'Auto Cast');
}

/** Every editable text of the form as { get, set } pairs. */
function formSlots(ed, { withLabels = true } = {}) {
    const slots = [];
    for (const sec of ed.tpl) {
        const store = sectionStore(ed.sheet, sec);
        for (const f of sec.fields) {
            const key = norm(f.label);
            const v = store.fields[key];
            if (Array.isArray(v)) v.forEach((_, i) => slots.push({ get: () => v[i], set: (x) => { v[i] = x; } }));
            else if (v) slots.push({ get: () => store.fields[key], set: (x) => { store.fields[key] = x; } });
        }
        for (const it of store.free) {
            if (withLabels && it.label) slots.push({ get: () => it.label, set: (x) => { it.label = x; } });
            if (it.value) slots.push({ get: () => it.value, set: (x) => { it.value = x; } });
        }
    }
    if (!ed.hideSeeds) ed.sheet.seeds.forEach((_, i) => slots.push({ get: () => ed.sheet.seeds[i], set: (x) => { ed.sheet.seeds[i] = x; } }));
    return slots;
}

/** A label translation is usable when it exists and still says {{user}} wherever the label does. */
function labelTrOk(label, translated) {
    return !!translated && (!/\{\{user\}\}/i.test(label) || /\{\{user\}\}/i.test(translated));
}
/** Labels already asked for in this session, so a label the model keeps getting wrong is not requested on every visit. */
const labelTried = new Set();

async function ensureTranslations() {
    const ed = ui.editor;
    if (!ed || ed.mode !== 'form' || ed.busy) return;
    const s = getSettings();
    if (!s.labelTr || typeof s.labelTr !== 'object') s.labelTr = {};
    // Label translations are shared by every chat, so one that has a player's name written into it is thrown away and fetched again.
    const need = (label) => !labelTrOk(label, s.labelTr[label]) && !labelTried.has(label);
    const labels = [];
    for (const sec of ed.tpl) {
        if (need(sec.title)) labels.push(sec.title);
        for (const f of sec.fields) if (need(f.label)) labels.push(f.label);
    }
    const values = [];
    for (const slot of formSlots(ed)) {
        const v = oneLine(slot.get());
        if (v && !ed.tr[v] && !hasForeign(v) && !values.includes(v)) values.push(v);
    }
    const uniqueLabels = [...new Set(labels)];
    if (!uniqueLabels.length && !values.length) return;
    ed.busy = '한글로 옮기는 중…';
    renderWindow();
    const result = await translateBatch([...uniqueLabels, ...values], { toEnglish: false });
    uniqueLabels.forEach((l, i) => {
        labelTried.add(l);
        if (labelTrOk(l, result[i])) s.labelTr[l] = result[i]; else delete s.labelTr[l];
    });
    const fetched = {};
    values.forEach((v, i) => { const t = result[uniqueLabels.length + i]; if (t) { ed.tr[v] = t; fetched[v] = t; } });
    if (uniqueLabels.length) saveSettings();
    // Keep what was just translated with the entry, so reading the sheet again costs nothing: also when it was closed
    // without saving, or closed while the translation was still on its way.
    if (Object.keys(fetched).length) keepSheetTr(ed.worldName, ed.uid, fetched).catch(err => console.warn(LOG, 'translations not kept', err));
    if (ui.editor !== ed) return;
    ed.busy = '';
    ed.dirtyTr = true;
    renderWindow();
}

async function keepSheetTr(worldName, uid, fetched) {
    const data = await loadWorld(worldName);
    const target = data?.entries?.[uid];
    if (!target || !target[TAG]) return;
    target[TAG].tr = { ...viewTr(target[TAG]), ...fetched };
    target[TAG].trLang = getSettings().viewLang;
    await saveWorld(worldName, data);
}

function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(44, ta.scrollHeight + 2)}px`;
}

function formText(ed, get, set, { placeholder = '', fk = '' } = {}) {
    const ta = el('textarea', { class: 'ac-input is-auto', rows: '1', placeholder, 'data-fk': fk || null });
    ta.value = get() ?? '';
    const ko = el('div', { class: 'ac-ko' });
    const paint = () => {
        const v = oneLine(ta.value);
        const typed = ed.typed.get(v);
        const text = typed ? `내가 쓴 말: ${typed}` : (ed.showKo ? (ed.tr[v] ?? '') : '');
        ko.textContent = text;
        ko.style.display = text ? '' : 'none';
    };
    ta.addEventListener('input', () => { set(oneLine(ta.value)); autoGrow(ta); paint(); });
    paint();
    return el('div', { class: 'ac-cell' }, [ta, ko]);
}

function removeMark(onclick) {
    return el('div', { class: 'ac-x is-small', role: 'button', tabindex: '0', title: '지우기', 'aria-label': '지우기', text: '✕', onclick });
}

function renderForm() {
    const ed = ui.editor;
    const s = getSettings();
    const lt = (text) => (ed.showKo && labelTrOk(text, s.labelTr?.[text])) ? s.labelTr[text] : '';
    const rerender = () => renderWindow();
    const body = el('div', { class: 'ac-body' });

    const nameInput = el('input', { class: 'ac-input is-wide', type: 'text', maxlength: 80 });
    nameInput.value = ed.name;
    nameInput.addEventListener('input', () => { ed.name = nameInput.value; });
    const keysInput = el('input', { class: 'ac-input is-wide', type: 'text', placeholder: '쉼표로 나눠 적어요' });
    keysInput.value = ed.keys;
    keysInput.addEventListener('input', () => { ed.keys = keysInput.value; });

    body.append(
        el('div', { class: 'ac-run' }, [
            el('div', { class: 'ac-status', text: ed.busy || (ed.needsReview ? '영어로 옮긴 칸을 확인하고 저장을 한 번 더 눌러 주세요.' : '칸에 한글로 적어도 돼요. 저장할 때 영어로 옮겨서 보여 드려요.') }),
            button(ed.busy ? '옮기는 중…' : (ed.showKo ? '한글 숨기기' : '한글로 보기'), () => {
                if (ed.busy) return;
                ed.showKo = !ed.showKo;
                getSettings().showKo = ed.showKo;
                saveSettings();
                renderWindow();
                if (ed.showKo) ensureTranslations().catch(reportFormError);
            }),
            ed.showKo && !ed.busy ? button('다시 번역', () => {
                // Drops the translations of this sheet and fetches them again.
                ed.tr = {};
                ensureTranslations().catch(reportFormError);
            }) : null,
        ]),
        el('div', { class: 'ac-group' }, [el('div', { class: 'ac-sheet' }, [
            el('div', { class: 'ac-field' }, [el('label', { class: 'ac-label is-col' }, [el('span', { text: '이름' }), nameInput])]),
            el('div', { class: 'ac-field' }, [el('label', { class: 'ac-label is-col' }, [el('span', { text: '키워드 (대화에 이 말이 나오면 시트가 들어가요)' }), keysInput])]),
        ])]),
    );

    for (const sec of ed.tpl) {
        const store = sectionStore(ed.sheet, sec);
        const secKey = norm(sec.title);
        const showEmpty = ed.open.has(secKey);
        const rows = [];
        let hidden = 0;
        for (const f of sec.fields) {
            const key = norm(f.label);
            const cur = store.fields[key];
            const filled = Array.isArray(cur) ? cur.length > 0 : !!cur;
            if (!filled && !showEmpty) { hidden++; continue; }
            const head = el('div', { class: 'ac-fld-label' }, [el('span', { text: f.label }), lt(f.label) ? el('span', { class: 'ac-fld-ko', text: lt(f.label) }) : null]);
            if (f.kind === 'list') {
                const items = Array.isArray(cur) ? cur : (store.fields[key] = []);
                rows.push(el('div', { class: 'ac-field' }, [
                    head,
                    ...items.map((_, i) => el('div', { class: 'ac-item' }, [
                        formText(ed, () => items[i], (x) => { items[i] = x; }, { fk: `${secKey}|${key}|${i}` }),
                        removeMark(() => { items.splice(i, 1); rerender(); }),
                    ])),
                    button('+ 추가', () => { items.push(''); ed.focusKey = `${secKey}|${key}|${items.length - 1}`; rerender(); }, 'is-ghost'),
                ]));
            } else {
                rows.push(el('div', { class: 'ac-field' }, [
                    head,
                    formText(ed, () => store.fields[key], (x) => { if (x) store.fields[key] = x; else delete store.fields[key]; }),
                ]));
            }
        }
        if (sec.free || store.free.length) {
            rows.push(el('div', { class: 'ac-field' }, [
                el('div', { class: 'ac-fld-label' }, [el('span', { text: sec.fields.length ? '그 밖의 항목' : '항목' })]),
                ...store.free.map((it, i) => {
                    const label = el('input', { class: 'ac-input is-wide', type: 'text', maxlength: 80, placeholder: '항목 이름', 'data-fk': `${secKey}|free|${i}` });
                    label.value = it.label ?? '';
                    label.addEventListener('input', () => { it.label = label.value.trim(); });
                    return el('div', { class: 'ac-item' }, [
                        el('div', { class: 'ac-cell' }, [label, formText(ed, () => it.value, (x) => { it.value = x; }, { placeholder: '내용' })]),
                        removeMark(() => { store.free.splice(i, 1); rerender(); }),
                    ]);
                }),
                button('+ 추가', () => { store.free.push({ label: '', value: '' }); ed.focusKey = `${secKey}|free|${store.free.length - 1}`; rerender(); }, 'is-ghost'),
            ]));
        }
        if (hidden > 0 || showEmpty) {
            rows.push(el('div', { class: 'ac-field' }, [
                button(showEmpty ? '빈 항목 접기' : `빈 항목 ${hidden}개 펼치기`, () => {
                    if (showEmpty) ed.open.delete(secKey); else ed.open.add(secKey);
                    rerender();
                }, 'is-ghost'),
            ]));
        }
        body.append(el('div', { class: 'ac-group' }, [
            el('div', { class: 'ac-group-title' }, [
                el('span', { text: sec.title }),
                lt(sec.title) ? el('span', { class: 'ac-fld-ko', text: lt(sec.title) }) : null,
            ]),
            el('div', { class: 'ac-sheet' }, rows),
        ]));
    }

    if (ed.hideSeeds) {
        body.append(el('div', { class: 'ac-hint ac-note', text: `숨은 설정 ${ed.sheet.seeds.length}개는 가려 두었어요. 저장해도 그대로 남아요.` }));
    } else if (ed.sheet.seeds.length || s.seeds) {
        const seeds = ed.sheet.seeds;
        body.append(el('div', { class: 'ac-group' }, [
            el('div', { class: 'ac-group-title', text: '숨은 설정' }),
            el('div', { class: 'ac-sheet' }, [el('div', { class: 'ac-field' }, [
                ...seeds.map((_, i) => el('div', { class: 'ac-item' }, [
                    formText(ed, () => seeds[i], (x) => { seeds[i] = x; }, { fk: `seed|${i}` }),
                    removeMark(() => { seeds.splice(i, 1); rerender(); }),
                ])),
                button('+ 추가', () => { seeds.push(''); ed.focusKey = `seed|${seeds.length - 1}`; rerender(); }, 'is-ghost'),
            ])]),
        ]));
    }
    if (ed.sheet.extra.length) {
        body.append(el('div', { class: 'ac-hint ac-note', text: `양식에 없는 섹션 ${ed.sheet.extra.length}개는 그대로 유지돼요. "원문 편집"에서 고칠 수 있어요.` }));
    }

    requestAnimationFrame(() => {
        body.querySelectorAll('textarea.is-auto').forEach(autoGrow);
        if (ed.focusKey) {
            const target = [...body.querySelectorAll('[data-fk]')].find(n => n.getAttribute('data-fk') === ed.focusKey);
            ed.focusKey = '';
            target?.focus({ preventScroll: true });
        }
    });
    const back = () => { ui.editor = null; renderWindow(); };
    return [
        el('div', { class: 'ac-head' }, [
            el('div', { class: 'ac-head-text' }, [
                el('div', { class: 'ac-title', text: ed.name || '이름 없음' }),
                el('div', { class: 'ac-sub', text: '월드인포에는 영어로 저장돼요. 한글은 이 화면에서만 보여요.' }),
            ]),
        ]),
        body,
        el('div', { class: 'ac-foot' }, [
            button('취소', back),
            button('원문 편집', () => openRawEditor(ed.worldName, ed.uid).catch(reportFormError)),
            button(ed.busy || (ed.needsReview ? '확인하고 저장' : '저장'), () => { if (!ed.busy) saveForm().catch(reportFormError); }, ed.busy ? 'is-primary is-busy' : 'is-primary'),
        ]),
    ];
}

async function saveForm() {
    const ed = ui.editor;
    if (!ed || ed.mode !== 'form') return;

    // Text written in the user's own language is turned into English first and shown for review.
    const foreign = formSlots(ed).filter(slot => {
        const v = oneLine(slot.get());
        return v && hasForeign(v) && !ed.reviewed.has(v);
    });
    if (foreign.length) {
        ed.busy = '영어로 옮기는 중…';
        renderWindow();
        const originals = foreign.map(slot => oneLine(slot.get()));
        const english = await translateBatch(originals, { toEnglish: true });
        if (ui.editor !== ed) return;
        foreign.forEach((slot, i) => {
            const en = english[i];
            if (!en) return;
            slot.set(en);
            ed.reviewed.add(en);
            ed.tr[en] = originals[i];
            ed.typed.set(en, originals[i]);
        });
        ed.busy = '';
        ed.needsReview = true;
        ed.dirtyTr = true;
        renderWindow();
        toastr.info('영어로 옮겼어요. 확인하고 저장을 한 번 더 눌러 주세요.', 'Auto Cast');
        return;
    }

    const s = getSettings();
    for (const sec of ed.tpl) {
        const store = sectionStore(ed.sheet, sec);
        for (const [key, v] of Object.entries(store.fields)) {
            if (Array.isArray(v)) {
                const kept = v.map(oneLine).filter(Boolean);
                if (kept.length) store.fields[key] = kept; else delete store.fields[key];
            } else if (!oneLine(v)) {
                delete store.fields[key];
            }
        }
        store.free = store.free.filter(it => oneLine(it.value));
    }
    ed.sheet.seeds = ed.sheet.seeds.map(oneLine).filter(Boolean);

    const fresh = await loadWorld(ed.worldName);
    const target = fresh?.entries?.[ed.uid];
    if (!target || !target[TAG]) throw new Error('이 인물의 항목이 월드인포에서 사라졌어요.');
    const meta = target[TAG];
    const newName = oneLine(ed.name);
    if (newName) meta.name = newName;
    setNameField(ed.sheet, ed.tpl, meta.name);
    syncEntry(target);
    target.content = renderSheet(meta.name, ed.sheet, ed.tpl);
    if (parseNames(ed.keys).join(', ') !== parseNames(ed.keysBefore).join(', ')) {
        target.key = parseNames(ed.keys);
        meta.keysLocked = true;
    } else if (!meta.keysLocked) {
        target.key = buildKeys(meta.name, [...(meta.aliases ?? []), ...(meta.titles ?? [])], Array.isArray(target.key) ? target.key : []);
    }
    // Keep only translations that still belong to a line of this sheet.
    const live = new Set(formSlots({ ...ed, hideSeeds: false }).map(slot => oneLine(slot.get())));
    const tr = {};
    for (const [en, ko] of Object.entries(ed.tr)) if (live.has(en)) tr[en] = ko;
    meta.tr = tr;
    meta.trLang = s.viewLang;
    await saveWorld(ed.worldName, fresh);
    toastr.success('시트를 저장했어요.', 'Auto Cast');
    ui.editor = null;
    renderWindow();
}

// ----- Raw text editor (whole entry as text) -----

async function openRawEditor(worldName, uid) {
    const data = await loadWorld(worldName);
    const entry = data?.entries?.[uid];
    if (!entry || !entry[TAG]) return;
    const isLore = entry[TAG].type === 'lore';
    const parts = (!isLore && getSettings().seedSpoiler) ? splitSeeds(entry.content ?? '') : { body: entry.content ?? '', block: '' };
    ui.editor = { mode: 'raw', worldName, uid, lore: isLore, title: isLore ? `${entry[TAG].name} 수정` : `${entry[TAG].name} 시트 수정`, value: parts.body, hidden: parts.block, keys: (Array.isArray(entry.key) ? entry.key : []).join(', ') };
    if (isLore && getSettings().showKo) {
        // With the reading language on, a note opens in that language. Lines left as they are go back to their English on saving.
        const tr = viewTr(entry[TAG]);
        ui.editor.tr = tr;
        ui.editor.value = String(ui.editor.value).split('\n').map(l => (LORE_HEAD_RE.test(l) ? l : (tr[oneLine(l)] ?? l))).join('\n');
    }
    renderWindow();
}

function renderEditor() {
    const ed = ui.editor;
    const ta = el('textarea', { class: 'ac-input ac-code', spellcheck: 'false' });
    ta.value = ed.value;
    const keys = el('input', { class: 'ac-input is-wide', type: 'text', placeholder: '쉼표로 나눠 적어요' });
    keys.value = ed.keys;
    const back = () => { ui.editor = null; renderWindow(); };
    const askBox = el('input', { class: 'ac-input', type: 'text', maxlength: 300, placeholder: '예: 통금 시간을 자정으로 바꿔줘' });
    const askNote = el('div', { class: 'ac-hint' });
    const askBtn = button('고쳐 받기', () => reviseNote(ta, askBox, askBtn, askNote));
    return [
        el('div', { class: 'ac-head' }, [
            el('div', { class: 'ac-head-text' }, [
                el('div', { class: 'ac-title', text: ed.title }),
                el('div', { class: 'ac-sub', text: ed.lore ? (ed.tr ? '한글로 고치거나 새로 쓴 줄은 저장할 때 영어로 옮겨 넣어요. 첫 줄 "# 이름"을 바꾸면 이름도 바뀌어요.' : '첫 줄 "# 이름"을 바꾸면 이름도 바뀌어요.') : '"## 섹션" 아래에 "- 항목: 내용"으로 써 주세요. 첫 줄 "# 이름"을 바꾸면 이름도 바뀌어요.' }),
            ]),
        ]),
        el('div', { class: 'ac-body is-editor' }, [
            el('label', { class: 'ac-label is-col' }, [el('span', { text: '키워드 (대화에 이 말이 나오면 시트가 들어가요)' }), keys]),
            ed.hidden ? el('div', { class: 'ac-hint', text: '숨은 설정은 가려 두었어요. 저장해도 그대로 남아요.' }) : null,
            ed.lore ? el('label', { class: 'ac-label is-col' }, [el('span', { text: '말로 고치기 (나머지는 그대로 두고 이 부분만 고쳐 줘요)' }), el('div', { class: 'ac-swap' }, [askBox, askBtn]), askNote]) : null,
            ta,
        ]),
        el('div', { class: 'ac-foot' }, [
            button('취소', back),
            button(ed.lore ? '저장' : '시트 저장', () => saveSheet(ta.value, keys.value).catch(err => { console.error(LOG, err); toastr.warning('시트를 저장하지 못했어요.', 'Auto Cast'); }), 'is-primary'),
        ]),
    ];
}

/** Asks the model to change the note in the editor as the user describes. The result lands in the editor; nothing is saved until the user saves. */
async function reviseNote(ta, box, btn, note) {
    const ed = ui.editor;
    const ask = String(box.value ?? '').trim();
    if (!ed || !ed.lore || ed.revBusy) return;
    if (!ask) {
        toastr.info('어떻게 고칠지 적어 주세요.', 'Auto Cast');
        return;
    }
    ed.revBusy = true;
    const stage = (text) => { if (note?.isConnected) note.textContent = text; };
    btn.textContent = '고치는 중…';
    btn.classList.add('is-busy');
    stage('고치는 중이에요. 모델이 답할 때까지 조금 걸려요.');
    try {
        const s = getSettings();
        const data = await loadWorld(ed.worldName);
        const entry = data?.entries?.[ed.uid];
        if (!entry?.[TAG]) throw new Error('entry is gone');
        const all = String(ta.value).replace(/\r\n/g, '\n').split('\n');
        const head = all.filter(l => LORE_HEAD_RE.test(l));
        const tr = ed.tr ?? {};
        const body = await intoEnglish(all.filter(l => !LORE_HEAD_RE.test(l) && l.trim()), tr);
        const kind = LORE_KINDS.includes(entry[TAG].kind) ? entry[TAG].kind : 'place';
        const name = oneLine((head.find(l => /^#\s/.test(l)) ?? '').replace(/^#\s+/, '')) || entry[TAG].name;
        const prompt = buildWorldRevisePrompt({
            name, kind, lines: body, instruction: ask,
            base: baseEntry(data)?.content ?? '',
            lore: readLore(data).filter(n => n.uid !== ed.uid),
            settings: s, context: worldContext(data), nameLang: resolveNameLang(),
        });
        const raw = await callModel(WORLD_SYSTEM, prompt, null, { light: true });
        let result;
        try {
            result = extractJson(raw);
        } catch (err) {
            console.warn(LOG, 'unparseable reply:', raw);
            throw new Error('고친 내용을 읽지 못했어요. (모델이 JSON이 아닌 답을 보냄)');
        }
        const out = (Array.isArray(result?.lines) ? result.lines : []).map(x => oneLine(fromModel(x))).filter(l => l && !LORE_HEAD_RE.test(l));
        if (!out.length) throw new Error('고친 내용을 받지 못했어요. 다시 시도해 주세요.');
        if (ui.editor !== ed) return;
        // The result goes in at once; lines that have no reading translation yet follow when it arrives.
        const show = () => {
            ta.value = `${[...head, ...out.map(l => ed.tr?.[l] ?? l)].join('\n')}\n`;
            ed.value = ta.value;
            return ta.value;
        };
        let shown = show();
        box.value = '';
        toastr.success('고친 내용을 넣었어요. 읽어 보고 "저장"을 눌러야 반영돼요.', 'Auto Cast');
        const missing = () => out.filter(l => !ed.tr?.[l] && !mostlyForeign(l));
        if (ed.tr && missing().length) {
            stage('고친 내용을 한글로 옮기는 중…');
            let why = '';
            try {
                await intoView(out, ed.tr);
            } catch (err) {
                console.warn(LOG, 'view translation failed', err);
                why = typeof err?.message === 'string' && /[\uAC00-\uD7A3]/.test(err.message) ? err.message : '';
            }
            if (ui.editor !== ed) return;
            // Only when the user has not typed in the meantime.
            if (ta.value === shown) shown = show();
            if (missing().length) {
                toastr.warning(`${why || '고친 줄을 한글로 옮기지 못했어요.'} 영어로 보이는 줄은 이대로 저장해도 되고, 저장한 뒤 목록에서 다시 번역돼요.`, 'Auto Cast');
            }
        }
    } catch (err) {
        console.error(LOG, err);
        sayError(err, '고치지 못했어요. 다시 시도해 주세요.');
    } finally {
        ed.revBusy = false;
        stage('');
        if (btn.isConnected) { btn.textContent = '고쳐 받기'; btn.classList.remove('is-busy'); }
    }
}

async function saveSheet(value, keysValue) {
    const { worldName, uid, keys: keysBefore, hidden } = ui.editor;
    const fresh = await loadWorld(worldName);
    const target = fresh?.entries?.[uid];
    if (!target || !target[TAG]) throw new Error('entry is gone');
    if (ui.editor.lore) {
        let body = String(value).replace(/\r\n/g, '\n');
        // Lines the user wrote in their own language go into the book in English, like everything else there.
        const before = new Set(String(target.content ?? '').split('\n'));
        const lines = body.split('\n');
        const shown = ui.editor.tr;
        if (shown) {
            lines.forEach((l, i) => {
                const en = LORE_HEAD_RE.test(l) ? undefined : Object.keys(shown).find(k => shown[k] === oneLine(l));
                if (en) lines[i] = en;
            });
            body = lines.join('\n');
        }
        const typed = lines.map((l, i) => (!LORE_HEAD_RE.test(l) && !before.has(l) && mostlyForeign(l) ? i : -1)).filter(i => i >= 0);
        if (typed.length) {
            const tr = {};
            const en = await intoEnglish(typed.map(i => lines[i]), tr);
            typed.forEach((i, n) => { lines[i] = en[n]; });
            body = lines.join('\n');
            target[TAG].tr = { ...viewTr(target[TAG]), ...tr };
            target[TAG].trLang = getSettings().viewLang;
        }
        const first = body.split('\n').find(l => /^#\s+\S/.test(l));
        const newName = first ? first.replace(/^#\s+/, '').trim() : '';
        if (newName && !sameName(newName, target[TAG].name)) {
            if (target.comment === target[TAG].title) { target.comment = loreTitle(target[TAG].kind, newName); target[TAG].title = target.comment; }
            target[TAG].name = newName;
        }
        target.content = body.endsWith('\n') ? body : body + '\n';
        if (parseNames(keysValue).join(', ') !== parseNames(keysBefore).join(', ')) target.key = parseNames(keysValue);
        await saveWorld(worldName, fresh);
        toastr.success('저장했어요.', 'Auto Cast');
        ui.editor = null;
        renderWindow();
        return;
    }
    let text = String(value).replace(/\r\n/g, '\n');
    if (hidden) text = `${text.trimEnd()}\n\n${hidden}\n`;
    const parsed = parseSheet(text, parseTemplate(getSettings().template));
    const meta = target[TAG];
    if (parsed.name && !sameName(parsed.name, meta.name)) {
        meta.name = parsed.name;
    }
    syncEntry(target);
    target.content = text.endsWith('\n') ? text : text + '\n';
    if (parseNames(keysValue).join(', ') !== parseNames(keysBefore).join(', ')) {
        target.key = parseNames(keysValue);
        meta.keysLocked = true;
    } else if (!meta.keysLocked) {
        target.key = buildKeys(meta.name, [...(meta.aliases ?? []), ...(meta.titles ?? [])], Array.isArray(target.key) ? target.key : []);
    }
    await saveWorld(worldName, fresh);
    toastr.success('시트를 저장했어요.', 'Auto Cast');
    ui.editor = null;
    renderWindow();
}

/** A row that keeps long text tucked away until its header is tapped. Closed by default. */
function folded(id, label, children) {
    const open = ui.unfolded.has(id);
    const content = el('div', { class: 'ac-fold-body' }, children);
    content.style.display = open ? '' : 'none';
    const mark = el('span', { class: 'ac-fold-mark', text: open ? '접기' : '펼치기' });
    const head = el('div', { class: 'ac-fold-head', role: 'button', tabindex: '0', 'aria-expanded': open ? 'true' : 'false' }, [el('span', { text: label }), mark]);
    const flip = () => {
        const now = content.style.display === 'none';
        content.style.display = now ? '' : 'none';
        mark.textContent = now ? '접기' : '펼치기';
        head.setAttribute('aria-expanded', now ? 'true' : 'false');
        if (now) ui.unfolded.add(id); else ui.unfolded.delete(id);
        if (now) content.querySelectorAll('textarea').forEach(t => { t.style.height = ''; });
    };
    head.addEventListener('click', flip);
    head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    return el('div', { class: 'ac-field ac-fold' }, [head, content]);
}

// ----- Roles tab -----

function renderRolesTab(body) {
    if (!hasChat()) {
        body.append(el('div', { class: 'ac-list' }, [el('div', { class: 'ac-empty' }, [
            el('div', { text: '배역은 채팅마다 따로 정해요. 채팅을 연 다음 다시 열어 주세요.' }),
        ])]));
    } else {
        const roles = chatRoles();
        const rows = roles.map(role => {
            const count = el('input', { class: 'ac-input ac-num', type: 'number', min: 1, max: 20, step: 1, inputmode: 'numeric', 'aria-label': '인원' });
            count.value = role.count;
            count.addEventListener('change', () => {
                let v = parseInt(count.value, 10);
                if (!Number.isFinite(v)) v = 1;
                role.count = Math.min(20, Math.max(1, v));
                saveChatState();
                renderWindow();
            });
            const filled = role.filledBy.length
                ? el('div', { class: 'ac-chips' }, role.filledBy.map(name => el('div', {
                    class: 'ac-chip', role: 'button', tabindex: '0', title: '이 배역에서 빼기',
                    onclick: () => {
                        role.filledBy = role.filledBy.filter(n => !sameName(n, name));
                        saveChatState();
                        renderWindow();
                    },
                }, [el('span', { text: name }), el('span', { class: 'ac-chip-x', text: '\u2715', 'aria-hidden': 'true' })])))
                : null;
            return el('div', { class: 'ac-field' }, [
                el('div', { class: 'ac-role-head' }, [
                    el('div', { class: 'ac-role-text' }, [
                        el('div', { class: 'ac-role-label', text: role.shown ? `${role.shown} (${role.label})` : role.label }),
                        role.note ? el('div', { class: 'ac-hint', text: role.note }) : null,
                    ]),
                    count,
                ]),
                el('div', { class: 'ac-role-foot' }, [
                    el('div', { class: 'ac-lines', text: `${role.count}명 중 ${role.filledBy.length}명 등장` }),
                    button('배역 삭제', () => {
                        const list = chatRoles();
                        const i = list.indexOf(role);
                        if (i >= 0) list.splice(i, 1);
                        saveChatState();
                        renderWindow();
                    }),
                ]),
                filled,
            ]);
        });

        const draft = ui.roleDraft;
        const label = el('input', { class: 'ac-input is-wide', type: 'text', maxlength: 80, placeholder: '남주 후보' });
        const note = el('input', { class: 'ac-input is-wide', type: 'text', maxlength: 200, placeholder: '몇 년 전 마을을 떠난 소꿉친구' });
        const howMany = el('input', { class: 'ac-input ac-num', type: 'number', min: 1, max: 20, step: 1, inputmode: 'numeric' });
        label.value = draft.label;
        note.value = draft.note;
        howMany.value = draft.count;
        label.addEventListener('input', () => { draft.label = label.value; });
        note.addEventListener('input', () => { draft.note = note.value; });
        howMany.addEventListener('input', () => { draft.count = howMany.value; });
        const typedLine = (text) => (text ? el('div', { class: 'ac-ko', text: `내가 쓴 말: ${text}` }) : null);
        const add = async () => {
            if (draft.busy) return;
            const text = oneLine(draft.label);
            const about = oneLine(draft.note);
            if (!text) {
                toastr.info('배역 이름을 먼저 적어 주세요.', 'Auto Cast');
                label.focus();
                return;
            }
            // Text in the user's own language is turned into English first and shown for review.
            const todo = [];
            if (hasForeign(text) && draft.reviewedLabel !== text) todo.push('label');
            if (about && hasForeign(about) && draft.reviewedNote !== about) todo.push('note');
            if (todo.length) {
                draft.busy = true;
                renderWindow();
                try {
                    const english = await translateBatch(todo.map(k => (k === 'label' ? text : about)), { toEnglish: true });
                    todo.forEach((k, i) => {
                        if (!english[i]) return;
                        if (k === 'label') { draft.typedLabel = text; draft.label = english[i]; draft.reviewedLabel = english[i]; }
                        else { draft.typedNote = about; draft.note = english[i]; draft.reviewedNote = english[i]; }
                    });
                    draft.review = true;
                    toastr.info('영어로 옮겼어요. 확인하고 한 번 더 눌러 주세요.', 'Auto Cast');
                } catch (err) {
                    console.error(LOG, err);
                    toastr.warning(err?.message ? String(err.message) : '영어로 옮기지 못했어요.', 'Auto Cast');
                }
                draft.busy = false;
                renderWindow();
                return;
            }
            let n = parseInt(draft.count, 10);
            if (!Number.isFinite(n)) n = 1;
            chatRoles().push({
                id: `r${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`,
                label: text,
                note: about,
                shown: draft.typedLabel && draft.reviewedLabel === text ? draft.typedLabel : '',
                count: Math.min(20, Math.max(1, n)),
                filledBy: [],
            });
            ui.roleDraft = newRoleDraft();
            saveChatState();
            renderWindow();
        };

        body.append(
            group('이 채팅의 배역', [
                ...rows,
                el('div', { class: 'ac-field is-form' }, [
                    el('label', { class: 'ac-label is-col' }, [el('span', { text: '배역' }), label, draft.review ? typedLine(draft.typedLabel) : null]),
                    el('label', { class: 'ac-label is-col' }, [el('span', { text: '어떤 인물인지 (선택)' }), note, draft.review ? typedLine(draft.typedNote) : null]),
                    el('div', { class: 'ac-role-foot' }, [
                        el('label', { class: 'ac-label' }, [el('span', { text: '인원' }), howMany]),
                        button(draft.busy ? '영어로 옮기는 중…' : (draft.review ? '확인하고 추가' : '배역 추가'), () => add(), 'is-primary'),
                    ]),
                ]),
            ]),
            el('div', { class: 'ac-hint ac-note', text: '아직 등장하지 않은 배역만 채팅 모델에게 귀띔해요. 이야기 흐름에 맞을 때 등장시키라고만 하니까 바로 나오지 않을 수 있어요. 배역이 없으면 만나는 인물을 그대로 기록해요. 한글로 적으면 영어로 옮겨서 보여 드리고, 확인한 뒤에 추가돼요.' }),
        );
    }

    const charGuide = textInput('charGuideText', '');
    body.append(group('새 인물의 매력', [
        field('인물 지침 넣기', toggle('charGuide'), '채팅 모델이 새 인물을 낼 때 뻔한 유형이나 이름 없는 엑스트라만 내지 않게 해요.'),
        folded('charGuide', '인물을 쓰는 지침', [
            el('div', { class: 'ac-field is-stacked' }, [charGuide]),
            el('div', { class: 'ac-role-foot' }, [
                el('div', { class: 'ac-hint', text: '원하는 분위기나 피하고 싶은 유형을 덧붙여도 돼요.' }),
                button('기본 지침 불러오기', () => { charGuide.value = DEFAULT_CHAR_GUIDE; getSettings().charGuideText = DEFAULT_CHAR_GUIDE; saveSettings(); }),
            ]),
        ]),
    ]));

    const guide = textInput('nameGuideText', '');
    const banned = textInput('bannedNames', 'Elara, Kael, Seraphina');
    body.append(group('새 인물 이름', [
        field('이름 지침 넣기', toggle('nameGuide'), '채팅 모델이 새 인물의 이름을 지을 때 아래 지침을 따르게 해요.'),
        folded('nameGuide', '이름 짓는 지침', [
            el('div', { class: 'ac-field is-stacked' }, [guide]),
            el('div', { class: 'ac-role-foot' }, [
                el('div', { class: 'ac-hint', text: '시대나 문화권을 적어 두면 더 잘 맞아요.' }),
                button('기본 지침 불러오기', () => { guide.value = DEFAULT_NAME_GUIDE; getSettings().nameGuideText = DEFAULT_NAME_GUIDE; saveSettings(); }),
            ]),
        ]),
        el('div', { class: 'ac-field is-stacked' }, [
            el('label', { class: 'ac-label' }, [el('span', { text: '나오지 않았으면 하는 이름' }), banned]),
            el('div', { class: 'ac-role-foot' }, [
                el('div', { class: 'ac-hint', text: '쉼표나 줄바꿈으로 나눠 적어요.' }),
                button('기본 목록 다시 넣기', () => {
                    const merged = parseNames(`${banned.value}, ${DEFAULT_BANNED_NAMES}`).join(', ');
                    banned.value = merged;
                    getSettings().bannedNames = merged;
                    saveSettings();
                }),
            ]),
        ]),
    ]));
}

// ----- World tab -----

function renderLoreTab(body) {
    const s = getSettings();
    const kinds = el('div', { class: 'ac-chips' }, LORE_KINDS.map(k => {
        const chip = el('div', { class: `ac-chip${s.loreKinds[k] ? ' is-on' : ''}`, role: 'button', tabindex: '0', text: LORE_KIND_LABEL[k] });
        chip.addEventListener('click', () => {
            const cur = getSettings();
            cur.loreKinds[k] = !cur.loreKinds[k];
            chip.classList.toggle('is-on', cur.loreKinds[k]);
            saveSettings();
        });
        return chip;
    }));
    const ask = el('textarea', { id: 'autocast_ask', class: 'ac-input', rows: '2', placeholder: '예: 마법학교 기숙사 제도를 짜줘' });
    ask.value = ui.ask;
    ask.addEventListener('input', () => { ui.ask = ask.value; });
    const draft = ui.loreDraft;
    const kindSelect = el('select', { class: 'ac-input' }, LORE_KINDS.map(k => el('option', { value: k, text: LORE_KIND_LABEL[k] })));
    kindSelect.value = draft.kind;
    kindSelect.addEventListener('change', () => { ui.loreDraft.kind = kindSelect.value; });
    const nameInput = el('input', { class: 'ac-input', type: 'text', maxlength: 80, placeholder: '예: 왕립 마법학교' });
    nameInput.value = draft.name;
    nameInput.addEventListener('input', () => { ui.loreDraft.name = nameInput.value; });
    const textInputEl = el('textarea', { class: 'ac-input', rows: '3', placeholder: '예: 수도 북쪽 언덕에 있는 귀족 전용 학교' });
    textInputEl.value = draft.text;
    textInputEl.addEventListener('input', () => { ui.loreDraft.text = textInputEl.value; });
    const clearDraft = () => { nameInput.value = ''; textInputEl.value = ''; };
    const onView = () => {
        if (ui.wb) { ui.wb.koTried = false; reviewDraft(ui.wb); }
        ui.koTried = '';
        renderWindow();
    };
    // A redraw that had to wait for the user to leave a form happens here.
    body.addEventListener('focusout', () => setTimeout(() => {
        if (ui.wb?.stale && !document.getElementById('autocast_base')?.contains(document.activeElement)) { ui.wb.stale = false; refreshBase(); }
        if (ui.loreStale && !document.getElementById('autocast_lore')?.contains(document.activeElement)) { ui.loreStale = false; refreshLore(); }
    }, 0));
    body.append(
        group('보기', [
            field('한글로 보기', toggle('showKo', onView)),
            el('div', { id: 'autocast_koretry', hidden: !(ui.koFailed || ui.wb?.koFailed) }, [actionRow('번역을 받지 못한 내용이 있어요.', [button('번역 다시 받기', () => {
                ui.koFailed = '';
                ui.koTried = '';
                ui.koState = '';
                if (ui.wb) { ui.wb.koTried = false; ui.wb.koFailed = false; }
                const box = document.getElementById('autocast_koretry');
                if (box) box.hidden = true;
                refreshBase();
                refreshLore();
            })])]),
            getSettings().showKo ? actionRow('', [button('번역 새로 받기', () => redoWorldKo().catch(err => { console.error(LOG, err); sayError(err, '하지 못했어요. 다시 시도해 주세요.'); }))]) : null,
        ]),
        el('div', { id: 'autocast_base', onclick: (e) => { if (e.target.closest?.('.ac-group-head')) setTimeout(growDraft, 0); } }),
        group('세부 항목 짜기', [
            stacked('같이 짜기', ask, '세계관 기초와 이미 있는 항목에 맞춰 초안을 써 줘요. 초안은 바로 들어가지 않고 아래 "승인을 기다리는 제안"에 올라와요.'),
            actionRow('', [button('초안 받기', (e) => askWorld(e?.currentTarget), 'is-primary')]),
        ]),
        foldGroup('wb-add', '항목 직접 추가', '장소나 조직 같은 항목을 직접 써서 넣어요.', [
            field('종류', kindSelect),
            field('이름', nameInput, '채팅에 이 이름이 나오면 항목이 들어가요.'),
            stacked('내용', textInputEl),
            actionRow('', [button('월드인포에 넣기', (e) => addLore(e?.currentTarget, clearDraft), 'is-primary')]),
        ]),
        group('세계 기록', [
            field('세계도 기록하기', toggle('lore'), '작중에 나온 장소, 조직, 세계관 같은 것을 분석 모델이 제안해요. 직접 승인한 것만 월드인포에 들어가요. 항목 제목에는 [장소], [세계관]처럼 종류가 붙어요.'),
            el('div', { class: 'ac-field' }, [
                el('div', { class: 'ac-label' }, [el('span', { text: '기록할 종류' })]),
                kinds,
            ]),
            field('항목 수 상한', numberInput('loreMax', 1, 200, 1, refreshLore)),
            field('항목당 토큰 상한', numberInput('loreTokens', 50, 2000, 50, refreshLore)),
        ]),
        el('div', { id: 'autocast_lore' }),
    );
}

let loreToken = 0;

async function refreshLore() {
    const box = document.getElementById('autocast_lore');
    if (!ui.overlay || !box) return;
    const s = getSettings();
    const token = ++loreToken;
    const worldName = activeWorld();
    if (!worldName) {
        box.replaceChildren(el('div', { class: 'ac-hint ac-note', text: '이 봇에 연결된 월드인포가 없어요. 봇에 월드인포를 연결하거나 "설정" 탭에서 직접 골라 주세요.' }));
        return;
    }
    let data = null;
    try {
        data = await loadWorld(worldName);
    } catch (err) {
        console.warn(LOG, err);
    }
    if (token !== loreToken) return;
    if (!data) {
        box.replaceChildren(el('div', { class: 'ac-hint ac-note', text: `월드인포 "${worldName}"을(를) 불러오지 못했어요.` }));
        return;
    }
    if (retitleLore(data)) await saveWorld(worldName, data);
    const lore = readLore(data);
    const tokens = await Promise.all(lore.map(n => countTokens(n.entry.content)));
    if (token !== loreToken) return;
    const pending = perWorldList('lorePending', worldName);

    const pendingRows = pending.map(p => {
        const target = p.target === null ? null : lore.find(n => n.uid === p.target);
        const ta = el('textarea', { class: 'ac-input', rows: '3' });
        ta.value = p.text;
        ta.addEventListener('input', () => { p.text = ta.value; saveSettings(); });
        return el('div', { class: 'ac-field' }, [
            el('div', { class: 'ac-row-head' }, [
                el('div', { class: 'ac-name', text: p.name }),
                el('div', { class: 'ac-tag', text: LORE_KIND_LABEL[p.kind] ?? p.kind }),
            ]),
            el('div', { class: 'ac-hint', text: p.target === null ? '새 항목이에요.' : (target ? `이미 있는 "${target.name}" 항목에 덧붙여요.` : '덧붙일 항목이 사라져서 새 항목으로 들어가요.') }),
            el('div', { class: 'ac-lore-text' }, [ta]),
            s.showKo && p.ko?.text && p.ko.src === oneLine(p.text) ? el('div', { class: 'ac-ko', text: p.ko.text })
                : s.showKo && oneLine(p.text) && !mostlyForeign(p.text) ? koWait() : null,
            el('div', { class: 'ac-role-foot' }, [
                button('버리기', () => dismissLore(worldName, p.id)),
                button('월드인포에 넣기', () => approveLore(worldName, p.id).catch(err => { console.error(LOG, err); toastr.warning('넣지 못했어요.', 'Auto Cast'); }), 'is-primary'),
            ]),
        ]);
    });

    const rows = lore.map((n, i) => el('div', { class: 'ac-field' }, [
        el('div', { class: 'ac-row-head' }, [
            el('div', { class: 'ac-name', text: n.name }),
            el('div', { class: 'ac-tag', text: LORE_KIND_LABEL[n.kind] ?? n.kind }),
            el('div', { class: `ac-count${tokens[i] >= s.loreTokens ? ' is-full' : ''}`, text: `${tokens[i].toLocaleString()} / ${Number(s.loreTokens).toLocaleString()} 토큰` }),
        ]),
        el('div', {
            class: 'ac-hint ac-clip ac-more', role: 'button', tabindex: '0', title: '눌러서 전체 보기',
            text: s.showKo ? n.text.split('\n').map(l => viewTr(n.entry[TAG])[oneLine(l)] ?? l).join('\n') : n.text,
            onclick: (e) => e.currentTarget.classList.toggle('ac-clip'),
        }),
        s.showKo && n.text.split('\n').some(l => oneLine(l) && !viewTr(n.entry[TAG])[oneLine(l)] && !mostlyForeign(l)) ? koWait() : null,
        el('div', { class: 'ac-role-foot' }, [
            el('div', {}),
            el('div', { class: 'ac-actions' }, [
                button('이 항목 더 짜기', () => {
                    const box = document.getElementById('autocast_ask');
                    if (!box) return;
                    ui.ask = `${n.name}: `;
                    box.value = ui.ask;
                    box.scrollIntoView({ block: 'center' });
                    box.focus();
                }),
                button('수정', () => openSheetEditor(worldName, n.uid)),
                button('삭제', () => removeLore(worldName, n.uid)),
            ]),
        ]),
    ]));

    box.replaceChildren(
        el('div', { class: 'ac-group' }, [
            el('div', { class: 'ac-group-title', text: `승인을 기다리는 제안 (${pending.length})` }),
            pendingRows.length
                ? el('div', { class: 'ac-sheet' }, pendingRows)
                : el('div', { class: 'ac-hint ac-note', text: s.lore ? '아직 제안이 없어요. 분석할 때 새로 나온 설정이 있으면 여기에 올라와요.' : '세계 기록이 꺼져 있어요.' }),
        ]),
        el('div', { class: 'ac-group' }, [
            el('div', { class: 'ac-group-title', text: `기록된 항목 (${lore.length} / ${s.loreMax})` }),
            rows.length
                ? el('div', { class: 'ac-sheet' }, rows)
                : el('div', { class: 'ac-hint ac-note', text: '승인한 제안이 여기에 쌓여요.' }),
        ]),
    );
    if (s.showKo) ensureLoreKo(worldName).catch(err => console.warn(LOG, 'view translation skipped', err));
}

/** Writes one world note to the book: a new one, or an addition to an existing one. Returns true when it was written. */
async function commitLore(worldName, p) {
    const s = getSettings();
    let text = oneLine(p.text);
    if (!text) {
        toastr.info('내용이 비어 있어요.', 'Auto Cast');
        return false;
    }
    const tr = {};
    if (mostlyForeign(text)) [text] = await intoEnglish([text], tr);
    else if (p.ko?.src === text && p.ko.text) tr[text] = p.ko.text;
    const data = await loadWorld(worldName);
    if (!data) throw new Error('world is gone');
    const lore = readLore(data);
    const target = p.target === null ? null : lore.find(n => n.uid === p.target);
    let entry;
    let content;
    if (target) {
        entry = target.entry;
        content = `${String(entry.content ?? '').trimEnd()}\n${text}\n`;
    } else {
        if (lore.length >= s.loreMax) {
            toastr.warning('항목 수 상한에 닿았어요. 상한을 올리거나 기록된 항목을 정리해 주세요.', 'Auto Cast');
            return false;
        }
        content = loreContent(p.name, p.kind, text);
    }
    const tokens = await countTokens(content);
    if (tokens > s.loreTokens) {
        toastr.warning(`이 내용을 넣으면 ${tokens}토큰이라 항목당 상한(${s.loreTokens})을 넘어요. 내용을 줄이거나 상한을 올려 주세요.`, 'Auto Cast');
        return false;
    }
    if (!target) {
        entry = await createEntry(worldName, data);
        if (!entry) throw new Error('entry not created');
        const title = loreTitle(p.kind, p.name);
        entry[TAG] = { v: 1, type: 'lore', kind: p.kind, name: p.name, title };
        entry.comment = title;
        entry.addMemo = true;
        placeNewEntry(entry);
        entry.key = parseNames([p.name, ...(p.aliases ?? [])].join('\n')).filter(k => k.length >= 2);
    }
    entry.content = content;
    if (Object.keys(tr).length) {
        entry[TAG].tr = { ...viewTr(entry[TAG]), ...tr };
        entry[TAG].trLang = s.viewLang;
    }
    await saveWorld(worldName, data);
    return true;
}

async function approveLore(worldName, id) {
    const pending = perWorldList('lorePending', worldName);
    const p = pending.find(x => x.id === id);
    if (!p) return;
    if (!(await commitLore(worldName, p))) return;
    const at = pending.indexOf(p);
    if (at >= 0) pending.splice(at, 1);
    saveSettings();
    refreshLore();
    ensureAltKeys(worldName).catch(err => console.warn(LOG, 'second-language keywords skipped', err));
}

function dismissLore(worldName, id) {
    const pending = perWorldList('lorePending', worldName);
    const p = pending.find(x => x.id === id);
    if (!p) return;
    if (p.target === null) {
        const dismissed = perWorldList('loreDismissed', worldName);
        if (!dismissed.some(n => sameName(n, p.name))) dismissed.push(p.name);
        while (dismissed.length > 100) dismissed.shift();
    }
    pending.splice(pending.indexOf(p), 1);
    saveSettings();
    refreshLore();
}

async function removeLore(worldName, uid) {
    const ctx = SillyTavern.getContext();
    const data = await loadWorld(worldName);
    const entry = data?.entries?.[uid];
    if (!entry || entry[TAG]?.type !== 'lore') return;
    const ok = await ctx.Popup.show.confirm('항목 삭제', `"${entry[TAG].name}" 항목을 월드인포에서 삭제할까요?`);
    if (ok !== ctx.POPUP_RESULT.AFFIRMATIVE) return;
    delete data.entries[uid];
    await saveWorld(worldName, data);
    refreshLore();
}

/** Brings titles this extension wrote in line with the current naming. Returns true when something changed. */
function retitleLore(data) {
    let changed = false;
    for (const e of loreEntries(data)) {
        const expected = loreTitle(e[TAG].kind, e[TAG].name);
        if (e.comment === e[TAG].title && e.comment !== expected) {
            e.comment = expected;
            e[TAG].title = expected;
            changed = true;
        }
    }
    return changed;
}

// ----- Settings tab -----

// ----- World tab: base setting, story direction, building notes together -----

function baseEntry(data) {
    return Object.values(data?.entries ?? {}).find(e => e && e[TAG] && typeof e[TAG] === 'object' && e[TAG].type === 'base') ?? null;
}

/** The direction in force: this chat's own, otherwise the default kept with the world. Nothing while the chat has it switched off. */
function effectiveTone(data) {
    const st = hasChat() ? getChatState() : null;
    if (st?.toneOff) return null;
    if (st?.tone && typeof st.tone === 'object') return st.tone;
    return baseEntry(data)?.[TAG]?.tone ?? null;
}

/** What the bot card and the entries this extension did not write already say, clipped to keep the request small. */
function worldContext(data) {
    const ctx = SillyTavern.getContext();
    const ch = !ctx.groupId && ctx.characterId !== undefined && ctx.characterId !== null ? ctx.characters?.[ctx.characterId] : null;
    const card = [ch?.description, ch?.scenario].map(x => String(x ?? '').trim()).filter(Boolean).join('\n').slice(0, 2000);
    const own = Object.values(data?.entries ?? {}).filter(e => e && !e[TAG] && !e.disable && String(e.content ?? '').trim());
    own.sort((a, b) => Number(!!b.constant) - Number(!!a.constant));
    const entries = [];
    let room = 10000;
    for (const e of own) {
        const text = oneLine(e.content).slice(0, 500);
        if (entries.length >= 40 || text.length > room) break;
        room -= text.length;
        entries.push({ title: oneLine(e.comment) || oneLine(e.key?.[0]) || 'Untitled', text });
    }
    return { card, entries };
}

/** The language world-building names are written in: the user's choice, or the language the chat is in (English before any chat exists). */
function resolveNameLang() {
    const s = getSettings();
    const view = String(s.viewLang || 'Korean').trim() || 'Korean';
    if (s.nameLang === 'en') return 'English';
    if (s.nameLang === 'view') return view;
    const chat = SillyTavern.getContext().chat ?? [];
    const recent = chat.slice(-6).map(m => String(m?.mes ?? '')).join(' ');
    return mostlyForeign(recent) ? view : 'English';
}

/** Renames the world notes and proposals whose names are in the other language, and carries the new names into every note text. */
async function alignNames(btn) {
    const worldName = activeWorld();
    if (!worldName || ui.alignBusy) return;
    const s = getSettings();
    const target = resolveNameLang();
    const off = (name) => (target === 'English' ? mostlyForeign(name) : !mostlyForeign(name));
    const pendingList = perWorldList('lorePending', worldName);
    const data = await loadWorld(worldName);
    if (!data) return;
    const names = [];
    for (const n of [...readLore(data).map(x => x.name), ...pendingList.map(x => oneLine(x.name))]) {
        if (n && off(n) && !names.some(x => sameName(x, n))) names.push(n);
    }
    if (!names.length) {
        toastr.info(`바꿀 이름이 없어요. 세계 항목 이름이 이미 모두 ${target === 'English' ? '영어' : '보는 언어'}예요.`, 'Auto Cast');
        return;
    }
    ui.alignBusy = true;
    const label = btn?.textContent;
    if (btn) { btn.textContent = '바꾸는 중…'; btn.classList.add('is-busy'); }
    try {
        const view = String(s.viewLang || 'Korean').trim() || 'Korean';
        const raw = await callModel(TRANSLATOR_SYSTEM, buildAltNamePrompt(names, view), Math.min(8000, Math.max(Number(s.maxTokens) || 2000, 400 + names.length * 60)), { translate: true });
        const res = extractJson(raw)?.t;
        if (!Array.isArray(res) || res.length !== names.length) throw new Error('이름을 받지 못했어요. 답이 잘렸다면 "분석 답변 최대 토큰"을 올려 보세요.');
        const fresh = await loadWorld(worldName);
        if (!fresh) return;
        const lore = readLore(fresh);
        const pairs = [];
        names.forEach((old, i) => {
            const next = oneLine((Array.isArray(res[i]) ? res[i] : [res[i]])[0]);
            if (!next || next.length > 80 || off(next)) return;
            if (lore.some(n => sameName(n.name, next)) || pairs.some(([, to]) => sameName(to, next))) return;
            pairs.push([old, next]);
        });
        if (!pairs.length) throw new Error('바꿀 이름을 받지 못했어요. 다시 시도해 주세요.');
        pairs.sort((a, b) => b[0].length - a[0].length);
        const renamed = (name) => pairs.find(([from]) => sameName(from, name))?.[1];
        for (const n of lore) {
            const e = n.entry;
            const next = renamed(n.name);
            e.content = swapNames(e.content, pairs);
            if (!next) continue;
            const meta = e[TAG];
            const keys = [next, ...(Array.isArray(e.key) ? e.key : [])].filter((k, i, all) => all.findIndex(x => sameName(x, k)) === i);
            e.key = keys;
            meta.name = next;
            meta.title = loreTitle(n.kind, next);
            e.comment = meta.title;
            // Both spellings are keywords now, so nothing is left to ask for.
            meta.altFor = [...new Set([...(Array.isArray(meta.altFor) ? meta.altFor : []), ...keys])];
        }
        const base = baseEntry(fresh);
        if (base) base.content = swapNames(base.content, pairs);
        for (const p of pendingList) {
            const next = renamed(oneLine(p.name));
            p.text = swapNames(p.text, pairs);
            if (!next) continue;
            p.aliases = [oneLine(p.name), ...(Array.isArray(p.aliases) ? p.aliases : [])].slice(0, 4);
            p.name = next;
        }
        await saveWorld(worldName, fresh);
        saveSettings();
        ui.koTried = '';
        if (ui.wb) { ui.wb.koTried = false; ui.wb.dirtyBase = false; }
        toastr.success(`이름 ${pairs.length}개를 바꿨어요. 원래 이름은 키워드로 남겨 뒀어요.`, 'Auto Cast');
    } catch (err) {
        console.error(LOG, err);
        sayError(err, '이름을 바꾸지 못했어요. 다시 시도해 주세요.');
    } finally {
        ui.alignBusy = false;
        if (btn?.isConnected) { btn.textContent = label; btn.classList.remove('is-busy'); }
    }
}

/** Replaces one name with another in everything this extension wrote to the book: character sheets, world notes, the world base, and waiting proposals. */
async function renameEverywhere(btn, clear) {
    const worldName = activeWorld();
    const from = oneLine(ui.swap.from);
    const to = oneLine(ui.swap.to);
    if (!worldName || ui.swapBusy) return;
    if (from.length < 2 || !to || to.length > 80) {
        toastr.info('바꿀 이름(2자 이상)과 새 이름을 적어 주세요.', 'Auto Cast');
        return;
    }
    if (sameName(from, to) && from === to) return;
    const ctx = SillyTavern.getContext();
    const pairs = [[from, to]];
    const hit = (text) => swapNames(text, pairs) !== String(text ?? '');
    const data = await loadWorld(worldName);
    if (!data) return;
    const ours = Object.values(data.entries ?? {}).filter(e => e && e[TAG] && typeof e[TAG] === 'object');
    const pendingList = perWorldList('lorePending', worldName);
    const touched = ours.filter(e => hit(e.content) || hit(e[TAG].name) || (Array.isArray(e.key) && e.key.some(hit))).length
        + pendingList.filter(p => hit(p.name) || hit(p.text)).length;
    if (!touched) {
        toastr.info(`"${from}"이(가) 들어간 항목이 없어요.`, 'Auto Cast');
        return;
    }
    const taken = ours.some(e => e[TAG].type !== 'base' && sameName(e[TAG].name, to) && !sameName(e[TAG].name, from));
    if (taken && ours.some(e => e[TAG].type !== 'base' && sameName(e[TAG].name, from))) {
        toastr.warning(`"${to}"(이)라는 항목이 이미 있어서 바꿀 수 없어요.`, 'Auto Cast');
        return;
    }
    const ok = await ctx.Popup.show.confirm('이름 한번에 바꾸기', `항목 ${touched}개에서 "${from}"을(를) "${to}"(으)로 바꿔요. 되돌릴 수 없고, 채팅 기록은 바뀌지 않아요.`);
    if (ok !== ctx.POPUP_RESULT.AFFIRMATIVE) return;
    ui.swapBusy = true;
    try {
        const swap = (text) => swapNames(text, pairs);
        const uniq = (list) => list.map(oneLine).filter((k, i, all) => k && all.findIndex(x => sameName(x, k)) === i);
        for (const e of ours) {
            const meta = e[TAG];
            const renamed = meta.type !== 'base' && hit(meta.name);
            e.content = swap(e.content);
            if (Array.isArray(meta.aliases)) meta.aliases = uniq(meta.aliases.map(swap));
            if (Array.isArray(e.key)) {
                // Second-language keywords made for the old name go; they are made again for the new one.
                const stale = renamed && !meta.keysLocked && Array.isArray(meta.alt) ? meta.alt : [];
                e.key = uniq(e.key.filter(k => !stale.some(a => sameName(a, k))).map(swap));
                if (stale.length || renamed) { meta.alt = []; meta.altFor = []; }
            }
            if (!renamed) continue;
            const ourTitle = meta.title !== undefined && String(e.comment ?? '') === meta.title;
            meta.name = swap(meta.name);
            if (meta.type === 'lore') {
                meta.title = loreTitle(LORE_KINDS.includes(meta.kind) ? meta.kind : 'place', meta.name);
                if (ourTitle) e.comment = meta.title;
            } else {
                syncEntry(e);
            }
        }
        for (const p of pendingList) {
            p.name = swap(p.name);
            p.text = swap(p.text);
            if (Array.isArray(p.aliases)) p.aliases = uniq(p.aliases.map(swap));
            delete p.ko;
        }
        await saveWorld(worldName, data);
        saveSettings();
        ui.koTried = '';
        if (ui.wb) { ui.wb.koTried = false; ui.wb.dirtyBase = false; }
        ui.swap = { from: '', to: '' };
        clear?.();
        toastr.success(`항목 ${touched}개에서 이름을 바꿨어요.`, 'Auto Cast');
        ensureAltKeys(worldName).catch(err => console.warn(LOG, 'second-language keywords skipped', err));
    } catch (err) {
        console.error(LOG, err);
        sayError(err, '이름을 바꾸지 못했어요.');
    } finally {
        ui.swapBusy = false;
    }
}

/**
 * Gives every entry this extension wrote keywords in both languages: the name as the story writes it, plus how it reads in the other one.
 * One small request covers all names that have not been handled yet. Entries whose keywords the user edited by hand are left alone.
 */
async function ensureAltKeys(worldName) {
    const s = getSettings();
    if (!s.altKeys || !worldName || altBusy) return false;
    altBusy = true;
    try {
        const pick = (data) => Object.values(data?.entries ?? {}).filter(e => e && e[TAG] && typeof e[TAG] === 'object' && e[TAG].type !== 'base' && e[TAG].name && !e[TAG].keysLocked);
        const jobs = [];
        for (const e of pick(await loadWorld(worldName))) {
            for (const name of altSources(e)) if (jobs.length < 40) jobs.push({ uid: e.uid, name });
        }
        if (!jobs.length) return false;
        const lang = String(s.viewLang || 'Korean').trim() || 'Korean';
        const raw = await callModel(TRANSLATOR_SYSTEM, buildAltNamePrompt(jobs.map(j => j.name), lang), Math.min(4000, 400 + jobs.length * 60), { translate: true });
        const res = extractJson(raw)?.t;
        if (!Array.isArray(res) || res.length !== jobs.length) throw new Error('unexpected reply for alternate names');
        const fresh = await loadWorld(worldName);
        if (!fresh) return false;
        const byUid = new Map(pick(fresh).map(e => [e.uid, e]));
        let touched = false;
        jobs.forEach((job, i) => {
            const e = byUid.get(job.uid);
            if (!e || !altSources(e).some(n => sameName(n, job.name))) return;
            addAltKeys(e, job.name, res[i]);
            touched = true;
        });
        if (touched) await saveWorld(worldName, fresh);
        return touched;
    } finally {
        altBusy = false;
    }
}

function worldKey(worldName) {
    return `${worldName}\n${hasChat() ? currentChatId() : ''}`;
}

/** Reading translations kept with an entry, as long as they are in the language the user reads now. */
function viewTr(meta) {
    return meta && meta.trLang === getSettings().viewLang && meta.tr && typeof meta.tr === 'object' ? { ...meta.tr } : {};
}

/** English text -> what the user reads. */
function toView(en, tr) {
    const key = oneLine(en);
    return getSettings().showKo && tr?.[key] ? tr[key] : key;
}

/** What the user reads or typed -> its English, when that is already known. */
function fromView(text, tr) {
    const v = oneLine(text);
    if (!v || !tr) return v;
    return Object.keys(tr).find(en => tr[en] === v) ?? v;
}

function pruneTr(tr, keep) {
    const out = {};
    for (const key of keep.map(oneLine)) if (key && tr[key]) out[key] = tr[key];
    return out;
}

/** Makes every text English, translating the ones typed in another language, and remembers the originals in tr. */
async function intoEnglish(texts, tr) {
    const out = texts.map(t => fromView(t, tr));
    const idx = out.map((t, i) => (mostlyForeign(t) ? i : -1)).filter(i => i >= 0);
    if (idx.length) {
        const res = await translateBatch(idx.map(i => out[i]), { toEnglish: true });
        idx.forEach((i, n) => {
            const en = oneLine(res[n]);
            if (!en) throw new Error('영어로 옮기지 못했어요. 다시 시도해 주세요.');
            if (tr) tr[en] = out[i];
            out[i] = en;
        });
    }
    return out;
}

/** Adds reading translations for English texts that have none yet. Returns true when tr grew. */
async function intoView(texts, tr) {
    const missing = [...new Set(texts.map(oneLine).filter(t => t && !tr[t] && !mostlyForeign(t)))];
    if (!missing.length) return false;
    const res = await translateBatch(missing, { toEnglish: false });
    let grew = false;
    missing.forEach((t, i) => { if (res[i]) { tr[t] = res[i]; grew = true; } });
    return grew;
}

/** The form state of the world base and the story direction. Unsaved typing survives a reload of the saved data. */
async function loadWorldDraft(worldName) {
    const key = worldKey(worldName);
    const prev = ui.wb?.key === key ? ui.wb : null;
    if (prev?.busy) return prev;
    let data = null;
    try {
        data = await loadWorld(worldName);
    } catch (err) {
        console.warn(LOG, err);
    }
    const entry = data ? baseEntry(data) : null;
    const meta = entry?.[TAG] ?? null;
    const st = hasChat() ? getChatState() : null;
    const tr = viewTr(meta);
    if (st) Object.assign(tr, viewTr({ tr: st.toneTr, trLang: st.toneTrLang }));
    if (prev) Object.assign(tr, prev.tr);
    const own = !!(st?.tone && typeof st.tone === 'object');
    const saved = parseBase(entry?.content);
    const tone = cleanTone(own ? st.tone : meta?.tone);
    const wb = {
        key, worldName, tr, own, ok: !!data, hasEntry: !!entry,
        fields: prev?.dirtyBase ? prev.fields : Object.fromEntries(BASE_FIELDS.map(([k]) => [k, toView(saved[k] ?? '', tr)])),
        tone: prev?.dirtyTone ? prev.tone : Object.fromEntries(TONE_FIELDS.map(([k]) => [k, toView(tone[k], tr)])),
        dirtyBase: !!prev?.dirtyBase, dirtyTone: !!prev?.dirtyTone,
        idea: prev?.idea ?? '',
        tokens: entry ? await countTokens(entry.content) : 0,
        busy: '', koTried: !!prev?.koTried, stale: false,
    };
    ui.wb = wb;
    return wb;
}

/** Shows every draft value in the language the user reads now, where a translation is known. */
function reviewDraft(wb) {
    for (const [k] of BASE_FIELDS) wb.fields[k] = toView(fromView(wb.fields[k], wb.tr), wb.tr);
    for (const [k] of TONE_FIELDS) wb.tone[k] = toView(fromView(wb.tone[k], wb.tr), wb.tr);
}

/** Fetches reading translations for the draft and keeps them with the saved data. Returns true when the view changed. */
async function ensureDraftKo(wb) {
    const texts = [...BASE_FIELDS.map(([k]) => fromView(wb.fields[k], wb.tr)), ...TONE_FIELDS.map(([k]) => fromView(wb.tone[k], wb.tr))];
    if (!(await intoView(texts, wb.tr))) return false;
    reviewDraft(wb);
    const s = getSettings();
    if (hasChat() && worldKey(wb.worldName) === wb.key && wb.own && !wb.dirtyTone) {
        const st = getChatState();
        st.toneTr = pruneTr(wb.tr, TONE_FIELDS.map(([k]) => st.tone?.[k]));
        st.toneTrLang = s.viewLang;
        saveChatState();
    }
    const data = await loadWorld(wb.worldName);
    const entry = data ? baseEntry(data) : null;
    if (entry) {
        const saved = parseBase(entry.content);
        const keep = [...BASE_FIELDS.map(([k]) => saved[k]), ...TONE_FIELDS.map(([k]) => entry[TAG].tone?.[k])];
        const next = pruneTr({ ...viewTr(entry[TAG]), ...wb.tr }, keep);
        if (JSON.stringify(next) !== JSON.stringify(viewTr(entry[TAG]))) {
            entry[TAG].tr = next;
            entry[TAG].trLang = s.viewLang;
            await saveWorld(wb.worldName, data);
        }
    }
    return true;
}

async function newBaseEntry(worldName, data) {
    const entry = await createEntry(worldName, data);
    if (!entry) throw new Error('entry not created');
    entry[TAG] = { v: 1, type: 'base', name: 'World setting', title: BASE_TITLE };
    entry.comment = BASE_TITLE;
    entry.addMemo = true;
    placeNewEntry(entry);
    entry.constant = true;
    entry.key = [];
    entry.content = '';
    entry.disable = true;
    return entry;
}

/** Shows a failure to the user: our own messages as written, anything else as the given fallback. */
function sayError(err, fallback) {
    const own = typeof err?.message === 'string' && /[\uAC00-\uD7A3]/.test(err.message);
    toastr.warning(own ? err.message : fallback, 'Auto Cast');
}

/** Runs one action on the draft with its buttons locked, and reports a failure to the user. */
async function withDraft(tag, fn) {
    const wb = ui.wb;
    if (!wb || wb.busy) return;
    wb.busy = tag;
    refreshBase();
    try {
        await fn(wb);
    } catch (err) {
        console.error(LOG, err);
        sayError(err, '하지 못했어요. 다시 시도해 주세요.');
    } finally {
        wb.busy = '';
        refreshBase();
    }
}

function fillBase() {
    return withDraft('fill', async (wb) => {
        const current = { ...wb.fields, genre: wb.tone.genre, mood: wb.tone.mood };
        const empty = [...BASE_FIELDS.map(([k]) => k), 'genre', 'mood'].filter(k => !oneLine(current[k]));
        if (!empty.length) {
            toastr.info('빈칸이 없어요. 새로 받고 싶은 칸을 비운 다음 다시 눌러 주세요.', 'Auto Cast');
            return;
        }
        if (!oneLine(wb.idea) && empty.length === BASE_FIELDS.length + 2) {
            toastr.info('아이디어를 한두 줄 적어 주세요.', 'Auto Cast');
            return;
        }
        const raw = await callModel(WORLD_SYSTEM, buildBasePrompt({ idea: wb.idea, fields: wb.fields, tone: wb.tone, empty, bans: getSettings().bans, context: worldContext(await loadWorld(wb.worldName)), nameLang: resolveNameLang() }));
        let result;
        try {
            result = extractJson(raw);
        } catch (err) {
            console.warn(LOG, 'unparseable reply:', raw);
            throw new Error('초안을 읽지 못했어요. (모델이 JSON이 아닌 답을 보냄)');
        }
        const written = [];
        for (const k of empty) {
            const v = oneLine(fromModel(result?.[k]));
            if (!v || v.length > 700 || EMPTY_VALUE_RE.test(v)) continue;
            if (k === 'genre' || k === 'mood') { wb.tone[k] = v; wb.dirtyTone = true; } else { wb.fields[k] = v; wb.dirtyBase = true; }
            written.push(v);
        }
        if (!written.length) throw new Error('채울 내용을 받지 못했어요. 아이디어를 조금 더 적어 보세요.');
        if (getSettings().showKo) {
            try {
                if (await intoView(written, wb.tr)) reviewDraft(wb);
            } catch (err) {
                console.warn(LOG, 'view translation skipped', err);
            }
        }
        toastr.success('빈칸을 채웠어요. 읽어 보고 고친 다음 저장해 주세요.', 'Auto Cast');
    });
}

function saveBase() {
    return withDraft('base', async (wb) => {
        const s = getSettings();
        const en = await intoEnglish(BASE_FIELDS.map(([k]) => wb.fields[k]), wb.tr);
        const content = baseContent(Object.fromEntries(BASE_FIELDS.map(([k], i) => [k, en[i]])));
        const tokens = await countTokens(content);
        if (tokens > s.baseTokens) throw new Error(`세계관 기초가 ${tokens}토큰이라 상한(${s.baseTokens})을 넘어요. 내용을 줄이거나 상한을 올려 주세요.`);
        const data = await loadWorld(wb.worldName);
        if (!data) throw new Error('월드인포를 불러오지 못했어요.');
        let entry = baseEntry(data);
        if (!entry && !content) {
            toastr.info('적은 내용이 없어요.', 'Auto Cast');
            return;
        }
        if (!entry) entry = await newBaseEntry(wb.worldName, data);
        const wasEmpty = !String(entry.content ?? '').trim();
        entry.content = content;
        if (!content) entry.disable = true; else if (wasEmpty) entry.disable = false;
        entry[TAG].tr = pruneTr({ ...viewTr(entry[TAG]), ...wb.tr }, [...en, ...TONE_FIELDS.map(([k]) => entry[TAG].tone?.[k])]);
        entry[TAG].trLang = s.viewLang;
        await saveWorld(wb.worldName, data);
        wb.dirtyBase = false;
        toastr.success('세계관 기초를 저장했어요.', 'Auto Cast');
    });
}

/** Saves the story direction: for this chat, and as the world's default when asked or when no chat is open. */
function saveTone(alsoDefault) {
    return withDraft('tone', async (wb) => {
        const s = getSettings();
        const en = await intoEnglish(TONE_FIELDS.map(([k]) => wb.tone[k]), wb.tr);
        const tone = Object.fromEntries(TONE_FIELDS.map(([k], i) => [k, en[i]]));
        if (worldKey(wb.worldName) !== wb.key) throw new Error('그 사이에 채팅이 바뀌었어요. 다시 저장해 주세요.');
        const inChat = hasChat();
        if (inChat) {
            const st = getChatState();
            st.tone = tone;
            st.toneTr = pruneTr(wb.tr, en);
            st.toneTrLang = s.viewLang;
            saveChatState();
        }
        if (!inChat || alsoDefault) {
            const data = await loadWorld(wb.worldName);
            if (!data) throw new Error('월드인포를 불러오지 못했어요.');
            let entry = baseEntry(data);
            if (!entry) entry = await newBaseEntry(wb.worldName, data);
            entry[TAG].tone = tone;
            entry[TAG].tr = { ...viewTr(entry[TAG]), ...pruneTr(wb.tr, en) };
            entry[TAG].trLang = s.viewLang;
            await saveWorld(wb.worldName, data);
        }
        wb.dirtyTone = false;
        toastr.success(inChat ? (alsoDefault ? '이 채팅과 세계관 기본값에 저장했어요.' : '이 채팅의 전개 방향을 저장했어요.') : '세계관 기본값으로 저장했어요.', 'Auto Cast');
    });
}

/** Drops this chat's own direction so the world's default applies again. */
function resetTone() {
    return withDraft('tone', async (wb) => {
        if (!hasChat() || worldKey(wb.worldName) !== wb.key) return;
        const st = getChatState();
        delete st.tone;
        delete st.toneTr;
        delete st.toneTrLang;
        saveChatState();
        wb.dirtyTone = false;
        toastr.success('세계관 기본값으로 되돌렸어요.', 'Auto Cast');
    });
}

function draftInput(store, key, flag, { placeholder = '' } = {}) {
    const ta = el('textarea', { class: 'ac-input is-auto', rows: '1', placeholder });
    ta.value = store[key] ?? '';
    ta.addEventListener('input', () => {
        store[key] = ta.value;
        if (flag && ui.wb) ui.wb[flag] = true;
        autoGrow(ta);
    });
    return ta;
}

function actionRow(hint, buttons) {
    return el('div', { class: 'ac-field' }, [el('div', { class: 'ac-role-foot' }, [
        el('div', { class: 'ac-hint', text: hint }),
        el('div', { class: 'ac-actions is-wrap' }, buttons),
    ])]);
}

function renderWorldDraft(wb) {
    const s = getSettings();
    const inChat = hasChat();
    const koNote = wb.koBusy ? '한글로 옮기는 중…' : (wb.koFailed ? '번역을 받지 못했어요.' : '');
    const busyBtn = (tag, label, busyLabel, onclick, variant = '') => button(tag && wb.busy === tag ? busyLabel : label, wb.busy ? () => {} : onclick, `${variant}${tag && wb.busy === tag ? ' is-busy' : ''}`.trim());
    return [
        foldGroup('wb-base', '세계관 기초', koNote || '채팅에 항상 들어가는 핵심 설정이에요. 짧을수록 좋아요.', [
            stacked('아이디어', draftInput(wb, 'idea', '', { placeholder: '예: 귀족만 마법을 쓰는 왕국의 마법학교' }), '한두 줄만 적고 "빈칸 채우기"를 누르면 아래 빈칸을 채워 줘요. 이미 쓴 칸은 건드리지 않아요.'),
            actionRow('', [busyBtn('fill', '빈칸 채우기', '채우는 중…', fillBase)]),
            ...BASE_FIELDS.map(([k, , label, placeholder]) => stacked(label, draftInput(wb.fields, k, 'dirtyBase', { placeholder }))),
            field('토큰 상한', numberInput('baseTokens', 100, 3000, 50, refreshBase)),
            actionRow(wb.hasEntry ? `저장된 내용 ${wb.tokens.toLocaleString()} / ${Number(s.baseTokens).toLocaleString()} 토큰` : '아직 저장한 적이 없어요.', [
                busyBtn('base', '저장', '저장하는 중…', saveBase, 'is-primary'),
            ]),
        ]),
        foldGroup('wb-tone', '전개 방향', koNote || (inChat ? '이 채팅을 어떤 맛으로 굴릴지 가볍게 일러둬요.' : '채팅을 열지 않아서 세계관 기본값을 고치는 중이에요.'), [
            inChat ? field('이 채팅에 넣기', switchEl(!getChatState().toneOff, (value) => {
                getChatState().toneOff = !value;
                saveChatState();
            }), '끄면 적어 둔 내용은 그대로 두고, 이 채팅에는 넣지 않아요.') : null,
            ...TONE_FIELDS.map(([k, label, placeholder]) => stacked(label, draftInput(wb.tone, k, 'dirtyTone', { placeholder }))),
            field('넣는 깊이', numberInput('toneDepth', 0, 20, 1), '채팅 끝에서 몇 번째 메시지 위에 넣을지예요. 숫자가 작을수록 끝에 가까워서 더 강하게 먹혀요. 모든 채팅에 똑같이 적용돼요.'),
            actionRow(
                !inChat ? '새 채팅은 이 기본값으로 시작해요.'
                    : wb.own ? '이 채팅에만 적용되는 방향이에요.'
                        : '지금은 세계관 기본값을 쓰고 있어요. 저장하면 이 채팅에만 적용돼요.',
                [
                    inChat && wb.own ? busyBtn('', '기본값으로 되돌리기', '', resetTone) : null,
                    inChat ? busyBtn('', '기본값으로도 저장', '', () => saveTone(true)) : null,
                    busyBtn('tone', '저장', '저장하는 중…', () => saveTone(false), 'is-primary'),
                ],
            ),
        ]),
    ];
}

/** Fits the draft's text boxes to their content. Boxes inside a closed group have no size yet, so this also runs when one opens. */
function growDraft() {
    document.getElementById('autocast_base')?.querySelectorAll('textarea.is-auto').forEach(autoGrow);
}

let baseToken = 0;

async function refreshBase() {
    const box = document.getElementById('autocast_base');
    if (!ui.overlay || !box) return;
    const token = ++baseToken;
    const worldName = activeWorld();
    if (!worldName) {
        box.replaceChildren();
        return;
    }
    const wb = await loadWorldDraft(worldName);
    if (token !== baseToken || !box.isConnected) return;
    if (!wb.ok) {
        box.replaceChildren();
        return;
    }
    const needKo = getSettings().showKo && !wb.busy && !wb.koTried;
    if (needKo) {
        wb.koTried = true;
        wb.koBusy = true;
        wb.koFailed = false;
    }
    box.replaceChildren(...renderWorldDraft(wb));
    growDraft();
    if (!needKo) return;
    try {
        await ensureDraftKo(wb);
    } catch (err) {
        console.warn(LOG, 'view translation failed', err);
        wb.koFailed = true;
        koFailToast(err);
        showKoRetry();
    } finally {
        wb.koBusy = false;
    }
    if (ui.wb !== wb || !box.isConnected) return;
    // Redrawing takes the keyboard away, so wait until the user has left the form.
    if (box.contains(document.activeElement)) wb.stale = true; else refreshBase();
}

/** Asks the model for world notes that answer what the user typed. The drafts land in the approval list. */
async function askWorld(btn) {
    const worldName = activeWorld();
    const request = String(ui.ask ?? '').trim();
    if (ui.askBusy) return;
    if (!worldName) {
        toastr.info('연결된 월드인포가 없어요.', 'Auto Cast');
        return;
    }
    if (!request) {
        toastr.info('무엇을 짤지 적어 주세요.', 'Auto Cast');
        return;
    }
    ui.askBusy = true;
    if (btn) { btn.textContent = '초안 쓰는 중…'; btn.classList.add('is-busy'); }
    try {
        const s = getSettings();
        const data = await loadWorld(worldName);
        if (!data) throw new Error('월드인포를 불러오지 못했어요.');
        const lore = readLore(data);
        const pendingList = perWorldList('lorePending', worldName);
        const capacity = loreCapacity(worldName, lore.length);
        const roster = readRoster(data, parseTemplate(s.template));
        const prompt = buildWorldAskPrompt({ request, base: baseEntry(data)?.content ?? '', tone: effectiveTone(data), lore, capacity, settings: s, context: worldContext(data), nameLang: resolveNameLang() });
        const raw = await callModel(WORLD_SYSTEM, prompt);
        let result;
        try {
            result = extractJson(raw);
        } catch (err) {
            console.warn(LOG, 'unparseable reply:', raw);
            throw new Error('초안을 읽지 못했어요. (모델이 JSON이 아닌 답을 보냄)');
        }
        const everyKind = { ...s, loreKinds: Object.fromEntries(LORE_KINDS.map(k => [k, true])) };
        const taken = [...roster.map(r => r.name), ...roster.flatMap(r => r.aliases)];
        const fresh = collectLore(result, { settings: everyKind, lore, pending: pendingList, dismissed: [], taken, capacity });
        for (const p of fresh) pendingList.push({ id: `w${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`, ...p });
        if (fresh.length) {
            saveSettings();
            ui.ask = '';
            const ta = document.getElementById('autocast_ask');
            if (ta) ta.value = '';
            toastr.success(`초안 ${fresh.length}개가 아래 "승인을 기다리는 제안"에 올라왔어요.`, 'Auto Cast');
        } else {
            toastr.info(capacity <= 0 ? '항목 수 상한에 닿아서 새 항목을 만들 수 없어요. 상한을 올리거나 항목을 정리해 주세요.' : '쓸 만한 초안이 없었어요. 조금 더 구체적으로 적어 보세요.', 'Auto Cast');
        }
    } catch (err) {
        console.error(LOG, err);
        sayError(err, '초안을 받지 못했어요. 다시 시도해 주세요.');
    } finally {
        ui.askBusy = false;
        if (btn?.isConnected) { btn.textContent = '초안 받기'; btn.classList.remove('is-busy'); }
        refreshLore();
    }
}

/** Adds a note the user wrote by hand. */
async function addLore(btn, clear) {
    const worldName = activeWorld();
    const d = ui.loreDraft;
    const name = oneLine(d.name);
    if (ui.addBusy) return;
    if (!worldName) {
        toastr.info('연결된 월드인포가 없어요.', 'Auto Cast');
        return;
    }
    if (name.length < 2 || name.length > 80) {
        toastr.info('이름을 2자에서 80자 사이로 적어 주세요.', 'Auto Cast');
        return;
    }
    ui.addBusy = true;
    if (btn) { btn.textContent = '넣는 중…'; btn.classList.add('is-busy'); }
    try {
        const data = await loadWorld(worldName);
        if (data && readLore(data).some(n => sameName(n.name, name))) {
            toastr.info('같은 이름의 항목이 이미 있어요. 그 항목을 수정하거나 "같이 짜기"로 덧붙여 주세요.', 'Auto Cast');
            return;
        }
        if (await commitLore(worldName, { kind: d.kind, name, aliases: [], text: d.text, target: null })) {
            ui.loreDraft = { kind: d.kind, name: '', text: '' };
            clear?.();
            refreshLore();
            ensureAltKeys(worldName).catch(err => console.warn(LOG, 'second-language keywords skipped', err));
        }
    } catch (err) {
        console.error(LOG, err);
        sayError(err, '넣지 못했어요.');
    } finally {
        ui.addBusy = false;
        if (btn?.isConnected) { btn.textContent = '월드인포에 넣기'; btn.classList.remove('is-busy'); }
    }
}

/** Throws away every reading translation of the world tab and fetches them again, for when the wording is not to the user's liking. */
async function redoWorldKo() {
    const worldName = activeWorld();
    if (!worldName || ui.koBusy || ui.wb?.koBusy || ui.wb?.busy) {
        toastr.info('지금 번역하는 중이에요. 끝난 뒤에 다시 눌러 주세요.', 'Auto Cast');
        return;
    }
    if (ui.wb?.dirtyBase || ui.wb?.dirtyTone) {
        toastr.info('세계관 기초나 전개 방향에 저장하지 않은 내용이 있어요. 먼저 저장해 주세요.', 'Auto Cast');
        return;
    }
    const ctx = SillyTavern.getContext();
    const ok = await ctx.Popup.show.confirm('번역 새로 받기', '세계 탭의 번역을 모두 지우고 새로 받아요. 한글로 직접 적었던 문장도 새 번역으로 바뀌어 보여요. (저장된 영어 원문은 그대로예요.)');
    if (ok !== ctx.POPUP_RESULT.AFFIRMATIVE) return;
    const data = await loadWorld(worldName);
    if (!data) return;
    let touched = false;
    for (const e of Object.values(data.entries ?? {})) {
        const meta = e?.[TAG];
        if (!meta || typeof meta !== 'object' || (meta.type !== 'lore' && meta.type !== 'base') || !meta.tr) continue;
        delete meta.tr;
        delete meta.trLang;
        touched = true;
    }
    for (const p of perWorldList('lorePending', worldName)) delete p.ko;
    saveSettings();
    if (hasChat()) {
        const st = getChatState();
        delete st.toneTr;
        delete st.toneTrLang;
        saveChatState();
    }
    ui.wb = null;
    ui.koTried = '';
    ui.koFailed = '';
    ui.koState = '';
    if (touched) await saveWorld(worldName, data);
    renderWindow();
}

function koFailToast(err) {
    const own = typeof err?.message === 'string' && /[\uAC00-\uD7A3]/.test(err.message);
    const why = own && !err.message.includes('읽지 못했어요') ? err.message : '번역을 받지 못했어요. 답이 잘렸다면 "분석 답변 최대 토큰"을 올려 보세요.';
    toastr.warning(`${why} "보기"의 "번역 다시 받기"로 다시 시도할 수 있어요.`, 'Auto Cast');
}

/** Placeholder where a reading translation will appear. */
function koWait() {
    return el('div', { class: 'ac-ko is-wait', text: ui.koState === 'failed' ? '번역을 받지 못했어요.' : '한글로 옮기는 중…' });
}

function showKoRetry() {
    const box = document.getElementById('autocast_koretry');
    if (box) box.hidden = false;
}

/** Fetches reading translations for the notes and proposals on screen, once per set of texts. */
async function ensureLoreKo(worldName) {
    const s = getSettings();
    if (!s.showKo) return;
    if (ui.koBusy) {
        // A request that arrives while one is running is not dropped: it runs again once that one ends.
        ui.koAgain = true;
        return;
    }
    ui.koBusy = true;
    ui.koAgain = false;
    let changed = false;
    try {
        const data = await loadWorld(worldName);
        if (!data) return;
        const pendingList = perWorldList('lorePending', worldName);
        const jobs = [];
        for (const n of readLore(data)) {
            const tr = viewTr(n.entry[TAG]);
            for (const line of n.text.split('\n').map(oneLine)) {
                if (line && !tr[line] && !mostlyForeign(line)) jobs.push({ text: line, uid: n.uid });
            }
        }
        for (const p of pendingList) {
            const text = oneLine(p.text);
            if (text && !mostlyForeign(text) && p.ko?.src !== text) jobs.push({ text, pid: p.id });
        }
        const sig = jobs.map(j => j.text).join('\n');
        if (!jobs.length || sig === ui.koTried || sig === ui.koFailed) return;
        let res;
        ui.koState = 'busy';
        try {
            res = await translateBatch(jobs.map(j => j.text), { toEnglish: false });
        } catch (err) {
            // Shown once; the same texts are not retried on their own until the user asks.
            ui.koFailed = sig;
            ui.koState = 'failed';
            console.warn(LOG, 'view translation failed', err);
            koFailToast(err);
            showKoRetry();
            changed = true;
            return;
        }
        ui.koState = res.every(Boolean) ? '' : 'failed';
        ui.koTried = sig;
        const fresh = await loadWorld(worldName);
        let worldChanged = false;
        jobs.forEach((job, i) => {
            const ko = res[i];
            if (!ko) return;
            if (job.uid !== undefined) {
                const e = fresh?.entries?.[job.uid];
                if (e?.[TAG]?.type !== 'lore') return;
                e[TAG].tr = { ...viewTr(e[TAG]), [job.text]: ko };
                e[TAG].trLang = s.viewLang;
                worldChanged = true;
            } else {
                const p = pendingList.find(x => x.id === job.pid);
                if (p && oneLine(p.text) === job.text) { p.ko = { src: job.text, text: ko }; changed = true; }
            }
        });
        if (worldChanged) await saveWorld(worldName, fresh);
        if (changed) saveSettings();
        changed = changed || worldChanged;
    } finally {
        ui.koBusy = false;
        if (ui.koAgain) setTimeout(() => ensureLoreKo(activeWorld()).catch(err => console.warn(LOG, 'view translation skipped', err)), 0);
        if (changed) {
            const box = document.getElementById('autocast_lore');
            if (box?.contains(document.activeElement)) ui.loreStale = true; else refreshLore();
        }
    }
}

function field(label, control, hint) {
    const isSwitch = control.classList?.contains('ac-switch');
    const row = isSwitch
        ? switchLabel('ac-label is-switch', label, control)
        : el('label', { class: 'ac-label' }, [el('span', { text: label }), control]);
    return el('div', { class: 'ac-field' }, [row, hint ? el('div', { class: 'ac-hint', text: hint }) : null]);
}

function stacked(label, control, hint) {
    return el('div', { class: 'ac-field is-stacked' }, [
        el('label', { class: 'ac-label' }, [el('span', { text: label }), control]),
        hint ? el('div', { class: 'ac-hint', text: hint }) : null,
    ]);
}

function numberInput(key, min, max, step = 1, after = null) {
    const input = el('input', { class: 'ac-input ac-num', type: 'number', min, max, step, inputmode: 'numeric' });
    input.value = getSettings()[key];
    input.addEventListener('change', () => {
        let v = parseInt(input.value, 10);
        if (!Number.isFinite(v)) v = defaultSettings[key];
        v = Math.min(max, Math.max(min, v));
        input.value = v;
        getSettings()[key] = v;
        saveSettings();
        after?.();
    });
    return input;
}

function lineInput(key, placeholder, after = null) {
    const input = el('input', { class: 'ac-input', type: 'text', maxlength: 40, placeholder });
    input.value = getSettings()[key] ?? '';
    input.addEventListener('change', () => {
        getSettings()[key] = input.value;
        saveSettings();
        after?.();
    });
    return input;
}

function selectInput(key, options, after) {
    const value = String(getSettings()[key] ?? '');
    const select = el('select', { class: 'ac-input' }, options.map(([val, label]) => el('option', { value: val, text: label })));
    select.value = value;
    if (select.value !== value) {
        // The saved choice no longer exists: keep it visible instead of silently switching.
        select.append(el('option', { value, text: `${value} (찾을 수 없음)` }));
        select.value = value;
    }
    select.addEventListener('change', () => {
        getSettings()[key] = select.value;
        saveSettings();
        after?.();
    });
    return select;
}

function toggle(key, onChange) {
    return switchEl(!!getSettings()[key], (value) => {
        getSettings()[key] = value;
        saveSettings();
        onChange?.(value);
    });
}

function textInput(key, placeholder) {
    const ta = el('textarea', { class: 'ac-input', rows: '3', placeholder });
    ta.value = getSettings()[key];
    ta.addEventListener('input', () => {
        getSettings()[key] = ta.value;
        saveSettings();
    });
    return ta;
}

/** A settings group that stays folded until its title is tapped. */
function foldGroup(id, title, about, children) {
    const open = ui.unfolded.has(id);
    const sheet = el('div', { class: 'ac-sheet' }, children);
    sheet.style.display = open ? '' : 'none';
    const mark = el('span', { class: 'ac-fold-mark', text: open ? '접기' : '펼치기' });
    const head = el('div', { class: 'ac-group-head', role: 'button', tabindex: '0', 'aria-expanded': open ? 'true' : 'false' }, [
        el('div', { class: 'ac-group-head-text' }, [
            el('div', { class: 'ac-group-head-title', text: title }),
            el('div', { class: 'ac-hint', text: about }),
        ]),
        mark,
    ]);
    const flip = () => {
        const now = sheet.style.display === 'none';
        sheet.style.display = now ? '' : 'none';
        mark.textContent = now ? '접기' : '펼치기';
        head.setAttribute('aria-expanded', now ? 'true' : 'false');
        head.classList.toggle('is-open', now);
        if (now) ui.unfolded.add(id); else ui.unfolded.delete(id);
    };
    if (open) head.classList.add('is-open');
    head.addEventListener('click', flip);
    head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    return el('div', { class: 'ac-group is-fold' }, [head, sheet]);
}

function group(title, children) {
    return el('div', { class: 'ac-group' }, [el('div', { class: 'ac-group-title', text: title }), el('div', { class: 'ac-sheet' }, children)]);
}

function renderSettingsTab(body) {
    const ctx = SillyTavern.getContext();
    const names = getWorldNames().slice().sort((a, b) => a.localeCompare(b));
    const profiles = ctx.extensionSettings.connectionManager?.profiles ?? [];
    const resync = () => syncAllEntries().catch(err => console.error(LOG, err));
    const swapFrom = el('input', { class: 'ac-input', type: 'text', maxlength: 80, placeholder: '바꿀 이름' });
    swapFrom.value = ui.swap.from;
    swapFrom.addEventListener('input', () => { ui.swap.from = swapFrom.value; });
    const swapTo = el('input', { class: 'ac-input', type: 'text', maxlength: 80, placeholder: '새 이름' });
    swapTo.value = ui.swap.to;
    swapTo.addEventListener('input', () => { ui.swap.to = swapTo.value; });
    const swapRow = el('div', { class: 'ac-swap' }, [swapFrom, el('span', { text: '\u2192', 'aria-hidden': 'true' }), swapTo]);
    const intervalField = field('몇 턴마다', numberInput('interval', 1, 50));
    const syncInterval = () => { intervalField.style.display = getSettings().mode === 'interval' ? '' : 'none'; };
    syncInterval();

    const positionField = field('넣는 위치', selectInput('entryPosition', [['0', '캐릭터 정의 앞'], ['1', '캐릭터 정의 뒤'], ['2', '작가 노트 위'], ['3', '작가 노트 아래'], ['4', '채팅 깊이 지정']], () => syncDepth()),
        '새로 만들어지는 항목이 프롬프트의 어디에 들어갈지예요. 실리태번 기본값은 "캐릭터 정의 앞"이에요.');
    const depthField = field('채팅 깊이', numberInput('entryDepth', 0, 100), '마지막 메시지에서 몇 번째 위에 넣을지예요.');
    const syncDepth = () => { depthField.style.display = String(getSettings().entryPosition) === '4' ? '' : 'none'; };
    syncDepth();

    body.append(
        group('기본', [
            field('자동 분석', toggle('enabled', renderWindow)),
            field('기록할 월드인포', selectInput('worldName', [['', linkedWorld() ? `자동: ${linkedWorld()}` : '자동 (연결된 월드인포 없음)'], ...names.map(n => [n, n])], renderWindow),
                '자동으로 두면 지금 봇에 연결된 월드인포에 기록해요. 봇에 없으면 채팅에 연결된 월드인포를 써요. 직접 고른 월드인포는 채팅에서 켜져 있어야 프롬프트에 들어가요.'),
            field('분석용 연결 프로필', selectInput('profileId', [['', '지금 채팅 모델'], ...profiles.map(p => [p.id, p.name || p.id])]),
                '분석과 번역에 쓰는 모델이에요. 고르지 않으면 지금 채팅 모델로 분석하고, 답변이 끝난 뒤에 실행돼요.'),
            field('번역용 연결 프로필', selectInput('trProfileId', [['', '분석용과 같게'], ...profiles.map(p => [p.id, p.name || p.id])]),
                '번역에만 쓰는 모델이에요. 따로 고르면 그 프로필의 프리셋은 쓰지 않고, 추론은 가장 낮게 요청해요. 빠르고 싼 모델을 권해요.'),
            field('번역 제한 시간(초)', numberInput('trTimeout', 10, 600, 10), '이 시간 안에 번역이 안 끝나면 멈추고 실패로 알려요.'),
            field('정원', numberInput('maxCharacters', 1, 100), '이 수를 넘으면 새 인물은 기록하지 않아요.'),
        ]),
        foldGroup('set-rules', '기준', '어떤 인물을 기록하고, 무엇을 적지 않을지', [
            stacked('생성 기준', textInput('criteria', 'Male characters only. Exclude anyone who looks older than 50.')),
            stacked('금지 요소', textInput('bans', 'No gore details. Never record real-world brand names.'),
                '분석 모델이 읽는 글이라 영어로 쓰면 가장 정확해요. 한국어로 써도 동작해요.'),
        ]),
        foldGroup('set-when', '분석 시점', '언제, 얼마나 읽고 분석할지', [
            field('언제 분석할까요', selectInput('mode', [['every', '메시지 보낼 때마다'], ['interval', '몇 턴마다'], ['manual', '버튼 누를 때만']], syncInterval)),
            intervalField,
            field('한 번에 읽을 메시지 수', numberInput('maxMessages', 2, 60)),
            field('분석 답변 최대 토큰', numberInput('maxTokens', 300, 16000, 100), '"분석 결과를 읽지 못했어요"가 뜨면 이 값을 올려 보세요.'),
            field('기록될 때 알림', toggle('notify')),
        ]),
        foldGroup('set-sheet', '시트', '시트를 어떻게 채우고 얼마나 길게 둘지', [
            field('이미 써진 줄', selectInput('updateMode', [['lock', '그대로 두기'], ['update', '바뀌면 고쳐 쓰기']])),
            field('인물당 토큰 상한', numberInput('sheetTokens', 300, 20000, 100), '상한에 닿으면 빈 한 줄 항목만 채워요. 영문 10,000자가 2,500토큰쯤이에요.'),
            field('쌓이는 항목 개수', numberInput('listCap', 1, 30), '버릇처럼 여러 개가 쌓이는 항목 하나에 들어가는 최대 개수예요.'),
            field('자유 항목 개수', numberInput('freeCap', 1, 50), '스킬, 관계, 트리비아 같은 섹션마다 들어가는 최대 개수예요.'),
        ]),
        foldGroup('set-entry', '월드인포 항목', '항목의 제목, 유지 턴 수, 넣는 위치', [
            field('제목 앞에 붙는 말', lineInput('titlePrefix', '[인물] ', resync), '항목 제목이 "붙는 말 + 이름"으로 만들어져요. 비워 두면 이름만 써요.'),
            field('불린 뒤 유지할 턴 수', numberInput('sticky', 0, 50, 1, resync), '키워드가 나온 뒤 이만큼은 이름이 안 나와도 시트가 유지돼요. 0이면 키워드가 나올 때만 들어가요.'),
            positionField,
            depthField,
            field('순서', numberInput('entryOrder', 0, 9999), '같은 위치에 들어가는 항목끼리의 순서예요. 실리태번 기본값은 100이에요.'),
            field('키워드를 두 언어로 넣기', toggle('altKeys'), '이름이 한글이면 영어 표기를, 영어면 한글 표기를 키워드에 함께 넣어요. 어느 언어로 채팅해도 항목이 불려 와요. 키워드를 직접 고친 항목은 건드리지 않아요.'),
            field('세계 항목 이름 언어', selectInput('nameLang', [['auto', '자동 (채팅 언어)'], ['en', '영어'], ['view', `보는 언어 (${getSettings().viewLang || 'Korean'})`]]), '"빈칸 채우기"와 "같이 짜기"가 장소나 조직 이름을 어느 언어로 지을지예요. 자동은 최근 채팅의 언어를 따르고, 채팅이 없으면 영어예요.'),
            actionRow('이미 만든 세계 항목과 제안의 이름을 위 언어로 바꿔요. 원래 이름은 키워드로 남아요.', [button('기존 이름 바꾸기', (e) => alignNames(e?.currentTarget))]),
            stacked('이름 한번에 바꾸기', swapRow, '인물 시트, 세계 항목, 세계관 기초, 승인을 기다리는 제안에서 이 이름을 모두 찾아 바꿔요. 채팅 기록은 바뀌지 않아요.'),
            actionRow('', [button('모두 바꾸기', (e) => renameEverywhere(e?.currentTarget, () => { swapFrom.value = ''; swapTo.value = ''; }))]),
            el('div', { class: 'ac-field' }, [el('div', { class: 'ac-hint', text: '넣는 위치와 순서는 앞으로 새로 만들어지는 항목에만 적용돼요. 이미 만들어진 항목과 월드인포 편집기에서 직접 고친 값은 건드리지 않아요.' })]),
        ]),
        foldGroup('set-seeds', '숨은 설정', '일부 인물에게 비밀 설정을 심어 두기', [
            field('숨은 설정 심기', toggle('seeds'), '인물에게 아직 드러나지 않은 비밀 설정(비설)을 한두 줄 미리 정해 둬요. 채팅 모델은 이걸 조금씩 드러내요. 끄면 작중에 나온 것만 기록해요.'),
            field('비설을 가질 확률 (%)', numberInput('seedChance', 0, 100, 5), '모든 인물이 비밀을 갖지는 않게 해요. 인물마다 한 번만 정하고, 인물 카드에서 직접 심거나 뺄 수 있어요.'),
            field('몇 줄 채워지면 정할까요', numberInput('seedMinLines', 1, 60), '인물 카드의 "n줄 채움" 숫자예요. 이름도 한 줄로 세요. 알려진 게 쌓인 뒤에 정해야 인물에 맞는 비설이 나와요.'),
            field('내 화면에서 가리기', toggle('seedSpoiler'), '숨은 설정을 인물 목록과 수정 화면에서 가려요. 월드인포 편집기에서는 그대로 보여요.'),
        ]),
        foldGroup('set-lang', '번역', '시트를 어떤 언어로 옮겨 볼지', [
            field('번역해서 볼 언어', lineInput('viewLang', 'Korean', () => { getSettings().labelTr = {}; saveSettings(); }), '인물 시트를 열었을 때 이 언어로 옮겨서 보여 줘요. 분석 모델이 읽는 말이라 영어로 적어 주세요. 월드인포에는 영어 원문만 들어가요.'),
        ]),
    );
}

// ----- Template tab -----

function renderTemplateTab(body) {
    const ta = el('textarea', { class: 'ac-input ac-code', spellcheck: 'false' });
    ta.value = getSettings().template;
    const save = () => {
        const text = ta.value.replace(/\r\n/g, '\n');
        if (!parseTemplate(text).length) {
            toastr.warning('"## 섹션 제목"이 하나도 없어서 저장하지 않았어요.', 'Auto Cast');
            return;
        }
        getSettings().template = text;
        saveSettings();
        toastr.success('양식을 저장했어요.', 'Auto Cast');
    };
    body.classList.add('is-editor');
    body.append(
        el('div', { class: 'ac-legend' }, [
            ['## 제목', '섹션'],
            ['- 항목', '한 줄 항목'],
            ['- 항목: 지침', '작성 지침 붙이기'],
            ['- 항목+', '여러 개가 쌓이는 항목'],
            ['* 지침', '자유 항목 허용'],
            ['* max 4: 지침', '자유 항목을 4개까지만'],
        ].map(([code, label]) => el('div', {}, [el('code', { text: code }), el('span', { text: label })]))),
        el('div', { class: 'ac-hint', text: '항목 이름과 지침은 분석 모델이 읽으니 영어로 써 주세요.' }),
        ta,
        el('div', { class: 'ac-foot is-inline' }, [
            button('기본 양식 불러오기', () => { ta.value = DEFAULT_TEMPLATE; }),
            button('양식 저장', save, 'is-primary'),
        ]),
    );
}

function addWandItem() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('autocast_wand')) return;
    const item = el('div', { id: 'autocast_wand', class: 'list-group-item flex-container flexGap5 interactable', tabindex: '0' }, [
        el('div', { class: 'fa-solid fa-users extensionsMenuExtensionButton' }),
        el('span', { text: 'Auto Cast' }),
    ]);
    item.addEventListener('click', openWindow);
    menu.append(item);
}

function init() {
    const { eventSource, event_types } = SillyTavern.getContext();
    getSettings();
    eventSource.on(event_types.APP_READY, () => {
        try {
            addWandItem();
            scheduleInjection();
        } catch (err) {
            console.error(LOG, 'UI init failed', err);
        }
    });
    eventSource.on(event_types.MESSAGE_SENT, (id) => {
        try {
            onMessageSent(id);
        } catch (err) {
            console.error(LOG, err);
        }
    });
    eventSource.on(event_types.GENERATION_ENDED, onGenerationFinished);
    eventSource.on(event_types.GENERATION_STOPPED, onGenerationFinished);
    eventSource.on(event_types.CHAT_CHANGED, () => {
        pending = null;
        ui.roleDraft = newRoleDraft();
        if (ui.overlay && !ui.editor) renderWindow();
        scheduleInjection();
    });
    eventSource.on(event_types.WORLDINFO_UPDATED, (name) => {
        if (!busy && name === activeWorld()) { refreshRoster(); refreshBase(); refreshLore(); scheduleInjection(); }
    });
    console.log(LOG, 'loaded');
}

export const __test = {
    DEFAULT_TEMPLATE, parseTemplate, parseSheet, renderSheet, applyUpdate, progressOf, emptyFieldsOf,
    extractJson, buildKeys, buildPrompt, applyResult, emptySheet, setNameField,
    buildInjection, parseNames, openCount, syncEntry, splitSeeds, buildLoreLines, collectLore, loreContent, loreBody, hasForeign, buildTranslatePrompt, DEFAULT_NAME_GUIDE, DEFAULT_CHAR_GUIDE,
    baseContent, parseBase, buildToneBlock, mostlyForeign, buildBasePrompt, buildWorldAskPrompt, rosterEntries, buildAltNamePrompt, altSources, addAltKeys, upgradeTemplateLabels, swapNames, buildWorldRevisePrompt,
};

if (typeof document !== 'undefined' && globalThis.SillyTavern?.getContext) {
    init();
}
