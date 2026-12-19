/**
 * Local mega sprite catalog + URL helpers.
 * Champions-exclusive / missing Showdown megas live in assets/mega-sprites/ (front) and assets/mega-sprites-back/ (back, same file names).
 * Other missing species sprites live in assets/missing-sprites/.
 * Prefer local GIFs before remote Showdown URLs.
 */
(function (global) {
    const LOCAL_MEGA_SPRITES = new Set([
        'absol-mega-z',
        'barbaracle-mega',
        'baxcalibur-mega',
        'chandelure-mega',
        'chesnaught-mega',
        'chimecho-mega',
        'clefable-mega',
        'crabominable-mega',
        'darkrai-mega',
        'delphox-mega',
        'dragalge-mega',
        'drampa-mega',
        'eelektross-mega',
        'emboar-mega',
        'excadrill-mega',
        'falinks-mega',
        'feraligatr-mega',
        'floette-eternal-mega',
        'froslass-mega',
        'garchomp-mega-z',
        'glimmora-mega',
        'golisopod-mega',
        'golurk-mega',
        'greninja-mega',
        'hawlucha-mega',
        'heatran-mega',
        'lucario-mega-z',
        'magearna-mega',
        'malamar-mega',
        'meganium-mega',
        'meowstic-f-mega',
        'meowstic-m-mega',
        'pyroar-mega',
        'raichu-mega-x',
        'raichu-mega-y',
        'scolipede-mega',
        'scovillain-mega',
        'scrafty-mega',
        'skarmory-mega',
        'staraptor-mega',
        'starmie-mega',
        'tatsugiri-mega',
        'victreebel-mega',
        'zeraora-mega',
        'zygarde-mega'
    ]);
    const LOCAL_MISSING_SPRITES = new Map([
        ['iron-boulder', 'iron-boulder'],
        ['iron-bundle', 'iron-bundle'],
        ['iron-crown', 'iron-crown'],
        ['iron-hands', 'iron-hands'],
        ['iron-jugulis', 'iron-jugulis'],
        ['iron-leaves', 'iron-leaves'],
        ['iron-moth', 'iron-moth'],
        ['iron-thorns', 'iron-thorns'],
        ['iron-treads', 'iron-treads'],
        ['iron-valiant', 'iron-valiant'],
        ['miraidon', 'miraidon'],
        ['ogerpon', 'ogerpon'],
        ['ogerpon-cornerstone', 'ogerpon-cornerstone-mask'],
        ['ogerpon-hearthflame', 'ogerpon-hearthflame-mask'],
        ['ogerpon-wellspring', 'ogerpon-wellspring-mask'],
        ['pecharunt', 'pecharunt'],
        ['tauros-paldea-aqua', 'tauros-paldea-aqua'],
        ['tauros-paldea-blaze', 'tauros-paldea-blaze'],
        ['tauros-paldea-combat', 'tauros-paldea-combat'],
        ['terapagos', 'terapagos'],
        ['terapagos-terastal', 'terapagos-terastal']
    ]);

    function getAssetPrefix() {
        const path = (typeof location !== 'undefined' && location.pathname) ? location.pathname.toLowerCase() : '';
        const nested = [
            '/pokedex/', '/movedex/', '/abilitydex/', '/itemdex/',
            '/calc/', '/builds/', '/teambuilder/', '/compare/', '/counter/', '/simulator/', '/settings/'
        ];
        if (typeof window !== 'undefined' && window.PCG_ROOT != null) return window.PCG_ROOT;
        return nested.some(d => path.includes(d)) ? '../' : '';
    }

    function cleanSpeciesSlug(species) {
        let name = String(species || '')
            .replace(/\u2640/g, 'f').replace(/\u2642/g, 'm')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
        // "Mega Charizard X" -> "Charizard-Mega-X"
        const lead = name.match(/^mega[ -](.+?)(?:[ -]([xyz]))?$/);
        if (lead) name = lead[1] + '-mega' + (lead[2] ? '-' + lead[2] : '');
        return name
            .replace(/ /g, '-')
            .replace(/\./g, '')
            .replace(/'/g, '')
            .replace(/:/g, '')
            .replace(/[^a-z0-9%-]/g, '');
    }

    function stripMegaSuffix(slug) {
        return (slug || '')
            .replace(/-mega-[xyz]$/, '')
            .replace(/-megax$/, '')
            .replace(/-megay$/, '')
            .replace(/-megaz$/, '')
            .replace(/-mega$/, '')
            .replace(/-primal$/, '');
    }

    function megaBaseSpeciesName(species) {
        const name = String(species || '').trim();
        const slug = stripMegaSuffix(cleanSpeciesSlug(name));
        if (/^tatsugiri(?:-(?:droopy|stretchy|curly))?$/.test(slug)) return 'Tatsugiri';
        return name.replace(/-Mega(?:-[XYZ])?$/i, '').replace(/-Primal$/i, '');
    }

    function megaSpriteBaseSlug(species) {
        return cleanSpeciesSlug(megaBaseSpeciesName(species));
    }

    /** @returns {'mega'|'mega-x'|'mega-y'|'mega-z'|'primal'|null} */
    function megaFormSuffixFromItem(item) {
        const it = (item || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!it || it === 'eviolite' || it === 'meteorite') return null;
        if (it === 'redorb' || it === 'blueorb') return 'primal';
        if (it.endsWith('itex')) return 'mega-x';
        if (it.endsWith('itey')) return 'mega-y';
        if (it.endsWith('itez')) return 'mega-z';
        if (it.endsWith('ite')) return 'mega';
        return null;
    }

    /** Infer form suffix from a failed remote sprite URL. */
    function megaFormSuffixFromUrl(url) {
        const src = (url || '').toLowerCase();
        if (!src.includes('mega') && !src.includes('primal')) return null;
        if (src.includes('mega-x') || src.includes('megax')) return 'mega-x';
        if (src.includes('mega-y') || src.includes('megay')) return 'mega-y';
        if (src.includes('mega-z') || src.includes('megaz')) return 'mega-z';
        if (src.includes('primal')) return 'primal';
        return 'mega';
    }

    function megaFormSuffixFromSpecies(species) {
        const slug = cleanSpeciesSlug(species);
        if (/-mega-x$|-megax$/.test(slug)) return 'mega-x';
        if (/-mega-y$|-megay$/.test(slug)) return 'mega-y';
        if (/-mega-z$|-megaz$/.test(slug)) return 'mega-z';
        if (/-primal$/.test(slug)) return 'primal';
        if (/-mega$/.test(slug)) return 'mega';
        return null;
    }

    function candidateBasenames(species, formSuffix) {
        const suffix = formSuffix || 'mega';
        let slug = megaSpriteBaseSlug(species);
        const out = [];

        // Meowstic gender variants
        if (slug === 'meowstic-f' || slug === 'meowsticfemale' || slug === 'meowstic-female') {
            out.push('meowstic-f-mega');
        } else if (slug === 'meowstic-m' || slug === 'meowsticmale' || slug === 'meowstic-male') {
            out.push('meowstic-m-mega');
        } else if (slug === 'meowstic') {
            out.push('meowstic-m-mega', 'meowstic-f-mega');
        }

        // Floette Eternal
        if (slug.includes('floette') && slug.includes('eternal')) {
            out.push('floette-eternal-mega');
            slug = 'floette-eternal';
        }

        out.push(`${slug}-${suffix}`);

        // Z-form local files use mega-z; some callers pass megaz
        if (suffix === 'mega-z') out.push(`${slug}-mega-z`);
        if (suffix === 'mega-x') out.push(`${slug}-mega-x`);
        if (suffix === 'mega-y') out.push(`${slug}-mega-y`);

        return out;
    }

    function resolveLocalMegaBasename(species, formSuffix) {
        const candidates = candidateBasenames(species, formSuffix || 'mega');
        for (const key of candidates) {
            if (LOCAL_MEGA_SPRITES.has(key)) return key;
        }
        return null;
    }

    function hasLocalMegaSprite(species, formSuffix) {
        return !!resolveLocalMegaBasename(species, formSuffix);
    }

    function getLocalMegaSpriteUrl(species, formSuffix, prefix) {
        const base = resolveLocalMegaBasename(species, formSuffix);
        if (!base) return null;
        const pfx = prefix != null ? prefix : getAssetPrefix();
        return `${pfx}assets/mega-sprites/${base}.gif`;
    }

    /**
     * Showdown ani URL for a mega/primal form.
     * Uses megax/megay/megaz (no hyphen before letter).
     */
    function getShowdownMegaSpriteUrl(species, formSuffix, shiny) {
        let slug = megaSpriteBaseSlug(species);
        const folder = shiny ? 'ani-shiny' : 'ani';
        let sdSuffix = '-mega';
        if (formSuffix === 'mega-x') sdSuffix = '-megax';
        else if (formSuffix === 'mega-y') sdSuffix = '-megay';
        else if (formSuffix === 'mega-z') sdSuffix = '-megaz';
        else if (formSuffix === 'primal') sdSuffix = '-primal';
        return `https://play.pokemonshowdown.com/sprites/${folder}/${slug}${sdSuffix}.gif`;
    }

    /**
     * Prefer local mega GIF when we ship one; otherwise Showdown.
     */
    function resolveMegaSpriteUrl(species, itemOrSuffix, options = {}) {
        const { shiny = false, prefix = getAssetPrefix(), preferLocal = true } = options;
        let formSuffix = null;
        if (itemOrSuffix && typeof itemOrSuffix === 'string' && /^(mega|mega-[xyz]|primal)$/.test(itemOrSuffix)) {
            formSuffix = itemOrSuffix;
        } else {
            formSuffix = megaFormSuffixFromItem(itemOrSuffix) || megaFormSuffixFromSpecies(species);
        }
        if (!formSuffix) return null;

        if (preferLocal) {
            const local = getLocalMegaSpriteUrl(species, formSuffix, prefix);
            if (local) return local;
        }
        return getShowdownMegaSpriteUrl(species, formSuffix, shiny);
    }

    /**
     * First fallback for a failed remote mega sprite → local catalog.
     * @returns {boolean} true if a local URL was applied
     */
    function applyLocalMegaFallback(img, species, formSuffixHint) {
        if (!img || !species) return false;
        const suffix = formSuffixHint
            || megaFormSuffixFromUrl(img.src)
            || megaFormSuffixFromSpecies(species)
            || 'mega';
        const local = getLocalMegaSpriteUrl(species, suffix);
        if (!local) return false;
        img.src = local;
        if (img.classList.contains('mega-toggle') || img.classList.contains('form-toggle')) {
            img.dataset.mega = local;
        }
        return true;
    }


    /* ------------------------------------------------------------------
     * Full sprite resolver (used by Pokedex, Home, Simulator, Movedex, ...)
     * One ordered list of URLs per species. The first one is the <img> src and every
     * onerror moves to the next, the same order the Builds page falls back in:
     *   local mega GIF -> Showdown animated (all id spellings) -> Smogon -> base species -> substitute
     * ------------------------------------------------------------------ */
    const SUBSTITUTE_URL = 'https://play.pokemonshowdown.com/sprites/ani/substitute.gif';
    const SD_MEGA_SUFFIX = { mega: 'mega', 'mega-x': 'megax', 'mega-y': 'megay', 'mega-z': 'megaz', primal: 'primal' };

    // Showdown names whose in-game form is the default one
    const SPRITE_ALIASES = {
        'giratina-altered': 'giratina',
        'mimikyu-disguised': 'mimikyu',
        'meowstic-m': 'meowstic',
        'darmanitan-standard': 'darmanitan',
        'aegislash-shield': 'aegislash',
        'basculin-red-striped': 'basculin'
    };

    // Items that change the species on the card (Mega Stones are handled by megaFormSuffixFromItem)
    const ITEM_FORMS = {
        rustedsword: ['zacian', 'zacian-crowned'],
        rustedshield: ['zamazenta', 'zamazenta-crowned'],
        wellspringmask: ['ogerpon', 'ogerpon-wellspring'],
        hearthflamemask: ['ogerpon', 'ogerpon-hearthflame'],
        cornerstonemask: ['ogerpon', 'ogerpon-cornerstone'],
        adamantcrystal: ['dialga', 'dialga-origin'],
        lustrousglobe: ['palkia', 'palkia-origin'],
        griseouscore: ['giratina', 'giratina-origin']
    };

    function spriteSlug(species) {
        const slug = cleanSpeciesSlug(species)
            .replace(/%/g, '')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');
        return SPRITE_ALIASES[slug] || slug;
    }

    function getLocalMissingSpriteUrl(species, options = {}) {
        const slug = spriteSlug(species);
        if (megaFormSuffixFromSpecies(slug)) return null;
        const stem = LOCAL_MISSING_SPRITES.get(slug);
        if (!stem) return null;
        const { shiny = false, back = false, prefix = getAssetPrefix() } = options;
        const variant = `${shiny ? '-shiny' : ''}${back ? '-back' : ''}`;
        return `${prefix}assets/missing-sprites/${stem}${variant}.gif`;
    }

    const DISPLAY_NAME_OVERRIDES = {
        'deoxys-attack': 'Attack Deoxys',
        'deoxys-defense': 'Defense Deoxys',
        'deoxys-speed': 'Speed Deoxys',
        'wormadam-plant': 'Plant Cloak Wormadam',
        'gastrodon-east': 'East Sea Gastrodon',
        'rotom-fan': 'Fan Rotom',
        'rotom-frost': 'Frost Rotom',
        'rotom-heat': 'Heat Rotom',
        'rotom-wash': 'Wash Rotom',
        'rotom-mow': 'Mow Rotom',
        'dialga-origin': 'Origin Forme Dialga',
        'palkia-origin': 'Origin Forme Palkia',
        'giratina-origin': 'Origin Forme Giratina',
        'giratina-altered': 'Altered Forme Giratina',
        'floette-eternal': 'Eternal Flower Floette',
        'floette-eternal-mega': 'Mega Eternal Flower Floette',
        'meowstic-m': 'Meowstic (Male)',
        'meowstic-f-mega': 'Mega Meowstic (Female)',
        'meowstic-m-mega': 'Mega Meowstic (Male)',
        'aegislash-blade': 'Blade Forme Aegislash',
        'zygarde-complete': 'Complete Forme Zygarde',
        'lycanroc-dusk': 'Dusk Lycanroc',
        'lycanroc-midnight': 'Midnight Lycanroc',
        'wishiwashi-school': 'School Form Wishiwashi',
        'zacian-crowned': 'Crowned Sword Zacian',
        'zamazenta-crowned': 'Crowned Shield Zamazenta',
        'urshifu-rapid-strike': 'Rapid Strike Urshifu',
        'toxtricity-lowkey': 'Low Key Toxtricity',
        'enamorus-therian': 'Therian Forme Enamorus',
        'tornadus-therian': 'Therian Forme Tornadus',
        'thundurus-therian': 'Therian Forme Thundurus',
        'landorus-therian': 'Therian Forme Landorus',
        'basculegion-f': 'Female Basculegion',
        'squawkabilly-blue': 'Blue Plumage Squawkabilly',
        'squawkabilly-yellow': 'Yellow Plumage Squawkabilly',
        'squawkabilly-white': 'White Plumage Squawkabilly',
        'wo-chien': 'Wo-Chien',
        'chien-pao': 'Chien-Pao',
        'ting-lu': 'Ting-Lu',
        'chi-yu': 'Chi-Yu',
        'calyrex-ice': 'Ice Rider Calyrex',
        'calyrex-shadow': 'Shadow Rider Calyrex',
        'eiscue-ice': 'Ice Face Eiscue',
        'eiscue-noice': 'Noice Face Eiscue',
        'kyurem-black': 'Black Kyurem',
        'kyurem-white': 'White Kyurem',
        'meowstic-f': 'Meowstic (Female)',
        'meowstic-m': 'Meowstic (Male)',
        'nidoran-f': 'Nidoran♀',
        'nidoran-m': 'Nidoran♂',
        'ogerpon-cornerstone': 'Cornerstone Ogerpon',
        'ogerpon-hearthflame': 'Hearthflame Ogerpon',
        'ogerpon-wellspring': 'Wellspring Ogerpon',
        'palafin-hero': 'Hero Palafin',
        'tatsugiri-droopy': 'Droopy Tatsugiri',
        'tatsugiri-stretchy': 'Stretchy Tatsugiri',
        'terapagos-stellar': 'Stellar Terapagos',
        'terapagos-terastal': 'Terastal Terapagos',
        'ursaluna-bloodmoon': 'Bloodmoon Ursaluna',
        'ho-oh': 'Ho-Oh',
        'mr-mime': 'Mr. Mime',
        'mime-jr': 'Mime Jr.',
        'porygon-z': 'Porygon-Z',
        'type-null': 'Type: Null',
        'jangmo-o': 'Jangmo-o',
        'hakamo-o': 'Hakamo-o',
        'kommo-o': 'Kommo-o',
        'tapu-koko': 'Tapu Koko',
        'tapu-lele': 'Tapu Lele',
        'tapu-bulu': 'Tapu Bulu',
        'tapu-fini': 'Tapu Fini'
    };
    const REGION_ADJECTIVES = { alola: 'Alolan', galar: 'Galarian', hisui: 'Hisuian', paldea: 'Paldean' };
    const FORM_LABELS = {
        'rapid-strike': 'Rapid Strike',
        'single-strike': 'Single Strike',
        'red-striped': 'Red-Striped',
        'blue-striped': 'Blue-Striped',
        'white-striped': 'White-Striped',
        lowkey: 'Low Key',
        therian: 'Therian Forme',
        incarnate: 'Incarnate Forme',
        origin: 'Origin Forme',
        complete: 'Complete Forme',
        attack: 'Attack Forme',
        defense: 'Defense Forme',
        speed: 'Speed Forme',
        droopy: 'Droopy',
        stretchy: 'Stretchy',
        crowned: 'Crowned',
        school: 'School Form',
        blade: 'Blade Form',
        eternal: 'Eternal',
        stellar: 'Stellar',
        terastal: 'Terastal',
        zen: 'Zen Mode',
        dusk: 'Dusk Form',
        midnight: 'Midnight Form',
        bloodmoon: 'Bloodmoon',
        unbound: 'Unbound',
        wash: 'Wash',
        heat: 'Heat',
        frost: 'Frost',
        fan: 'Fan',
        mow: 'Mow',
        east: 'East',
        west: 'West',
        plant: 'Plant',
        sandy: 'Sandy',
        trash: 'Trash',
        f: 'Female',
        m: 'Male'
    };

    function titleWords(value) {
        return String(value || '').split('-').map((word) => {
            const lower = word.toLowerCase();
            return lower ? lower.charAt(0).toUpperCase() + lower.slice(1) : '';
        }).join(' ');
    }

    function formatPokemonName(name) {
        const raw = String(name || '').trim();
        if (!raw || raw.includes('(')) return raw;
        const slug = cleanSpeciesSlug(raw).replace(/%/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
        if (DISPLAY_NAME_OVERRIDES[slug]) return DISPLAY_NAME_OVERRIDES[slug];

        const mega = slug.match(/^(.*)-mega(?:-([xyz]))?$/);
        if (mega) return `Mega ${titleWords(mega[1])}${mega[2] ? ` ${mega[2].toUpperCase()}` : ''}`;
        const primal = slug.match(/^(.*)-primal$/);
        if (primal) return `Primal ${titleWords(primal[1])}`;

        const regional = slug.match(/^(.*)-(alola|galar|hisui|paldea)(?:-(aqua|blaze|combat))?$/);
        if (regional) {
            const form = regional[3] ? ` (${titleWords(regional[3])})` : '';
            return `${REGION_ADJECTIVES[regional[2]]} ${titleWords(regional[1])}${form}`;
        }

        const form = Object.keys(FORM_LABELS).sort((a, b) => b.length - a.length)
            .find((suffix) => slug.endsWith(`-${suffix}`));
        if (form) return `${titleWords(slug.slice(0, -(form.length + 1)))} (${FORM_LABELS[form]})`;
        return titleWords(raw);
    }

    /**
     * Showdown file names put a hyphen only between the species and its forme, and drop every other one:
     * tauros-paldea-aqua -> tauros-paldeaaqua, mr-mime-galar -> mrmime-galar, tapu-koko -> tapukoko.
     * We cannot tell where the species ends, so every split point is tried, most likely first.
     */
    const MULTI_WORD_FIRST = ['mr', 'mime', 'type', 'tapu', 'iron', 'great', 'scream', 'brute', 'flutter', 'slither', 'sandy', 'roaring', 'walking', 'raging', 'gouging', 'wo', 'chien', 'ting', 'chi', 'ho', 'porygon', 'jangmo', 'hakamo', 'kommo'];

    function idVariants(slug) {
        const parts = slug.split('-').filter(Boolean);
        if (parts.length < 2) return [slug];
        const out = [];
        const add = (v) => { if (v && out.indexOf(v) < 0) out.push(v); };
        // Species whose own name has several words (Mr. Mime-Galar -> mrmime-galar): split after the second word first
        const order = [];
        for (let k = 1; k < parts.length; k++) order.push(k);
        if (MULTI_WORD_FIRST.indexOf(parts[0]) > -1 && order.length > 1) order.push(order.shift());
        order.forEach((k) => add(parts.slice(0, k).join('') + '-' + parts.slice(k).join('')));
        add(parts.join('-'));
        add(parts.join(''));
        return out;
    }

    function itemMatchesSpecies(item, slug) {
        const stone = String(item || '').toLowerCase().replace(/[^a-z]/g, '').replace(/ite[xyz]?$/, '').replace(/orb$/, '');
        const sp = slug.replace(/[^a-z]/g, '');
        return stone.length >= 3 && sp.slice(0, 4) === stone.slice(0, 4);
    }

    /**
     * @param {string} species  Name as the site stores it ("Charizard-Mega-X", "Tauros-Paldea-Aqua", ...)
     * @param {{shiny?:boolean, item?:string, prefix?:string}} [options]
     *   item: a held Mega Stone / Primal Orb / form item switches the sprite to that form (Charizard + Charizardite X)
     *   back: true -> local assets/mega-sprites-back/ (mega forms), then Showdown BACK sprites (sprites/ani-back/) for the exact form, then the normal front chain below
     * @returns {string[]} URLs to try in order
     */
    function spriteChain(species, options) {
        const o = options || {};
        if (o.back) {
            spriteChain.lastExact = [];
            const front = spriteChain(species, Object.assign({}, o, { back: false }));
            const exact = spriteChain.lastExact || [];
            const localBack = spriteChain.lastLocalBack || []; // assets/mega-sprites-back/<same name as the front gif>.gif (mega forms only)
            const backs = exact.map((u) => u.replace('/sprites/ani/', '/sprites/ani-back/').replace('/sprites/ani-shiny/', '/sprites/ani-back-shiny/'));
            const out = [];
            [getLocalMissingSpriteUrl(species, o)].concat(localBack, backs, front).forEach((u) => { if (u && out.indexOf(u) < 0) out.push(u); });
            return out;
        }
        const shiny = !!o.shiny;
        const prefix = o.prefix != null ? o.prefix : getAssetPrefix();
        let slug = spriteSlug(species);
        if (!slug) return [SUBSTITUTE_URL];

        let form = megaFormSuffixFromSpecies(slug);
        let base = form ? megaSpriteBaseSlug(slug) : slug;

        if (!form && o.item) {
            const it = String(o.item).toLowerCase().replace(/[^a-z0-9]/g, '');
            const itemForm = megaFormSuffixFromItem(o.item);
            if (itemForm && itemMatchesSpecies(o.item, slug)) {
                form = itemForm;
                base = megaSpriteBaseSlug(slug);
            } else if (ITEM_FORMS[it] && ITEM_FORMS[it][0] === slug) {
                slug = base = ITEM_FORMS[it][1];
            }
        }

        const folder = shiny ? 'ani-shiny' : 'ani';
        const smogonFolder = shiny ? 'xy-shiny' : 'xy';
        const sd = (id) => `https://play.pokemonshowdown.com/sprites/${folder}/${id}.gif`;
        const smogon = (id) => `https://www.smogon.com/dex/media/sprites/${smogonFolder}/${id}.gif`;
        const out = [];
        const add = (url) => { if (url && out.indexOf(url) < 0) out.push(url); };

        const exactSd = [];
        add(getLocalMissingSpriteUrl(species, o));
        if (form) {
            add(getLocalMegaSpriteUrl(base, form, prefix));
            idVariants(base).forEach((v) => { const u = sd(`${v}-${SD_MEGA_SUFFIX[form] || 'mega'}`); exactSd.push(u); add(u); });
            add(smogon(`${base}-${form}`));
        } else {
            idVariants(slug).forEach((v) => { const u = sd(v); exactSd.push(u); add(u); });
            add(smogon(slug));
        }
        spriteChain.lastLocalBack = form ? candidateBasenames(base, form).map((b) => `${prefix}assets/mega-sprites-back/${b}.gif`) : [];
        spriteChain.lastExact = exactSd; // read by the back-sprite branch above (same call stack, synchronous)

        // Nothing for this exact form: show the base species rather than a broken image
        idVariants(base).forEach((v) => add(sd(v)));
        const parts = base.split('-');
        if (parts.length > 1 && parts[0].length > 3) add(sd(parts[0]));
        return out;
    }

    function spriteUrl(species, options) {
        return spriteChain(species, options)[0];
    }

    /**
     * <img onerror> handler: moves to the next URL in the chain, then to the substitute sprite.
     * The chain is rebuilt from the same arguments, so inline attributes only need species (and shiny/item).
     */
    function spriteError(img, species, options) {
        if (!img || !img.dataset) return;
        const chain = spriteChain(species, options);
        const next = (parseInt(img.dataset.spIdx, 10) || 0) + 1;
        if (next < chain.length) {
            img.dataset.spIdx = String(next);
            img.src = chain[next];
            return;
        }
        img.onerror = null;
        img.dataset.spDead = '1';
        img.src = SUBSTITUTE_URL;
    }

    /** Set src + error handling on an <img> in one call (for code that builds elements, not HTML strings). */
    function bindSprite(img, species, options) {
        if (!img) return img;
        img.dataset.spIdx = '0';
        delete img.dataset.spDead;
        img.addEventListener('error', function () { spriteError(img, species, options); });
        img.src = spriteUrl(species, options);
        return img;
    }

    const api = {
        LOCAL_MEGA_SPRITES,
        LOCAL_MISSING_SPRITES,
        SUBSTITUTE_URL,
        spriteSlug,
        getLocalMissingSpriteUrl,
        formatPokemonName,
        spriteChain,
        spriteUrl,
        spriteError,
        bindSprite,
        getAssetPrefix,
        megaFormSuffixFromItem,
        megaFormSuffixFromUrl,
        megaFormSuffixFromSpecies,
        megaBaseSpeciesName,
        resolveLocalMegaBasename,
        hasLocalMegaSprite,
        getLocalMegaSpriteUrl,
        getShowdownMegaSpriteUrl,
        resolveMegaSpriteUrl,
        applyLocalMegaFallback
    };

    global.MegaSprites = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
