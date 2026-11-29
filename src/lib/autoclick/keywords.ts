/**
 * Multi-language list van knop-teksten die "weiger consent" betekenen.
 *
 * Gebruikt door de auto-click-fallback om de juiste knop te vinden
 * op sites die geen TCF/CMP gebruiken (custom consent-UIs).
 *
 * **Strenge match-regel:** we matchen alleen op EXACTE tekst (na
 * normalisatie: lowercase, trim, multi-space → single-space). Dit
 * voorkomt dat we per ongeluk een "Accept"-knop klikken die toevallig
 * "reject"-letters bevat. Beter veilig dan banners onbedoeld accepteren.
 *
 * Talen ondersteund in deze tekst-lijst: NL, EN, DE, FR, ES, IT, EL.
 * Voor specifieke fouten: voeg toe aan deze lijst, niet in detection-code.
 *
 * **Sinds v0.4.4 (sep 2026) is dit niet meer de enige taal-strategie.**
 * Woordenlijst per taal opbouwen is per definitie reactief — elke nieuwe
 * taal levert een nieuwe gebruikersmelding op vóór we 'm kunnen fixen.
 * Structurele aanvullingen, in volgorde van taalonafhankelijkheid:
 *
 *   1. `isRejectAttributeHint()` hieronder — matcht op id/class/data-*
 *      (bijna altijd Engels, ook bij gelokaliseerde zichtbare tekst).
 *      Taalonafhankelijk: één check, alle talen tegelijk.
 *   2. `setRemoteKeywords()` — remote keyword-aanvullingen via
 *      bannerbye.com/rules.json (zie src/lib/rules/), geen store-release
 *      nodig. Nieuwe-taal-keywords kunnen hier live binnen uren staan i.p.v.
 *      een release-golf van dagen tot weken.
 *   3. De self-herstellende pijplijn (Phase 2B/2C, bannerbye-landing-repo)
 *      detecteert de paginataal van een gemeld probleem en laat Claude
 *      kandidaat-keywords voorstellen als die taal hier nog ontbreekt —
 *      ter review, vóór ze naar rules.json gepromoveerd worden.
 *   4. `translate.ts` — on-device Translator-API (Chrome/Edge) als laatste
 *      redmiddel voor talen die nergens in 1-3 gedekt zijn.
 *
 * Deze bundled lijst blijft de baseline/fallback als geen van de andere
 * lagen matcht — hem uitbreiden blijft zinvol voor de grootste markten.
 */

export const REJECT_KEYWORDS: readonly string[] = [
  // === English ===
  'reject all',
  'reject all cookies',
  'reject',
  'decline all',
  'decline all cookies',
  'decline',
  // v0.4.10: TermsFeed Privacy Consent (freeprivacypolicy.com) — exacte match.
  'i decline',
  'i do not agree',
  'i don\'t agree',
  'deny all',
  'deny',
  'refuse all',
  'refuse',
  'do not accept',
  "don't accept",
  'necessary only',
  'only necessary',
  'essential only',
  'only essential',
  'use necessary cookies only',
  'use essential cookies only',
  // v0.4.0 (#170-test): typeless.com toont "Reject non-essential cookies".
  // PASS 1 is een exacte match, dus de losse variant 'reject' hielp hier niet.
  'reject non-essential cookies',
  'reject non-essential',
  'reject non essential cookies',
  'reject optional cookies',
  'decline optional cookies',
  'reject unnecessary cookies',
  'continue without accepting',
  'continue without consent',
  // v0.4.19 (derde route bij consent-or-pay): gratis weigerroute naast een
  // betaalknop. Staat hij in deze lijst, dan ziet consent-wall.ts er een echte
  // weigerknop in (vangrail 3) en klikt laag 5 'm in plaats van de muur te
  // laten staan.
  'continue without agreeing',
  'continue without accepting cookies',
  'continue without cookies',
  'proceed without accepting',
  // v0.1.5: courtesy-style decline-knoppen die we eerder gemist hebben.
  'no thanks',
  'no thank you',

  // === Nederlands ===
  'weigeren',
  // v0.4.13: claude.ai (NL) toont de gebiedende wijs "Weiger" — stond er niet.
  'weiger',
  'alles weigeren',
  'alle weigeren',
  'cookies weigeren',
  'afwijzen',
  'alles afwijzen',
  'alleen noodzakelijke',
  'alleen noodzakelijke cookies',
  'alleen functionele',
  'alleen functionele cookies',
  'alleen essentiële',
  'alleen essentiële cookies',
  // v0.3.5 (#168): varianten zónder buigings-e. Lieferando/Thuisbezorgd
  // (Just Eat Takeaway) gebruikt letterlijk "Alleen noodzakelijk" — die viel
  // eerder buiten de exacte match en liet de banner staan.
  'alleen noodzakelijk',
  'alleen functioneel',
  'alleen essentieel',
  'alleen technisch noodzakelijk',
  'alleen technisch noodzakelijke cookies',
  'doorgaan zonder accepteren',
  // v0.4.19 (derde route)
  'doorgaan zonder te accepteren',
  'doorgaan zonder toestemming',
  'verder zonder accepteren',
  'verder zonder te accepteren',
  'verder zonder accepteren',
  // v0.1.5: "Nee dank je"-varianten zoals op sabineboogaard.nl waar de
  // banner niet werd weggeklikt door v0.1.x. Beleefde refuse-tekst is in
  // Nederlandse e-commerce een veel voorkomend patroon naast het strakke
  // "Weigeren".
  'nee dank je',
  'nee, dank je',
  'nee bedankt',
  'nee, bedankt',
  'nee dank u',
  'nee, dank u',
  'nee dankje',
  'nee, dankje',

  // === Deutsch ===
  'ablehnen',
  'alle ablehnen',
  'alles ablehnen',
  'cookies ablehnen',
  'nicht akzeptieren',
  'nur erforderliche',
  'nur erforderliche cookies',
  'nur notwendige',
  'nur notwendige cookies',
  // v0.4.19 (freeletics.com, nov 2026): "Nur notwendige Cookies akzeptieren"
  // is de weigerknop — "akzeptieren" staat er wel in, maar alleen voor de
  // noodzakelijke cookies. Matching is exact, dus de hele knoptekst moet erin.
  'nur notwendige cookies akzeptieren',
  'nur notwendige akzeptieren',
  'nur erforderliche cookies akzeptieren',
  'nur erforderliche akzeptieren',
  'nur essenzielle cookies akzeptieren',
  'nur technisch notwendige cookies akzeptieren',
  'notwendige cookies akzeptieren',
  'nur notwendige cookies zulassen',
  'nur notwendige zulassen',
  // v0.4.0 (#170-test): event-buddy.de toont "Nur Essenzielle" — die variant
  // ontbrak, waardoor de banner bleef staan. Beide spellingen meenemen.
  'nur essenzielle',
  'nur essenzielle cookies',
  'nur essentielle',
  'nur essentielle cookies',
  'nur technisch notwendige',
  'nur technisch notwendige cookies',
  'essenzielle cookies',
  'weiter ohne zustimmung',
  // v0.4.19 (derde route)
  'weiter ohne einwilligung',
  'fortfahren ohne zustimmung',
  'fortfahren ohne einwilligung',
  'ohne zustimmung fortfahren',
  'ohne einwilligung fortfahren',
  // v0.1.5: courtesy-decline.
  'nein danke',

  // === Français ===
  'refuser',
  'tout refuser',
  'refuser tout',
  'refuser tous',
  'refuser tous les cookies',
  'continuer sans accepter',
  // v0.4.19 (derde route)
  'continuer sans consentir',
  'continuer sans accepter les cookies',
  // v0.4.19 (handmatige indexcontrole 21 nov: rtbf.be, marmiton.org)
  'refuser les cookies optionnels',
  'refuser les cookies facultatifs',
  "je n'accepte rien",
  'refuser et fermer',
  'refuser & fermer',
  'uniquement essentiels',
  'uniquement nécessaires',

  // === Español ===
  'rechazar',
  'rechazar todo',
  'rechazar todas',
  'rechazar todas las cookies',
  'sólo necesarias',
  'solo necesarias',
  'continuar sin aceptar',
  // v0.4.19 (derde route)
  'continuar sin consentir',
  'continuar sin aceptar cookies',

  // === Italiano ===
  'rifiuta',
  'rifiuta tutto',
  'rifiuta tutti',
  'solo necessari',
  'continua senza accettare',
  // v0.4.19 (derde route, ilfattoquotidiano.it e.a.)
  'continua senza consenso',
  'prosegui senza accettare',
  'continua senza accettare i cookie',

  // === Ελληνικά (Greek) ===
  // v0.4.3 (14 sep 2026): structurele fix na een gebruikersmelding over
  // coffeeisland.gr. De site draait "Cookie Control" (Civic UK, ccc-prefix
  // in de DOM) — geen van de vijf CMP-handlers uit laag 4 herkent dat, dus
  // het moet via deze generieke laag 5 opgelost worden. De weiger-knop op
  // coffeeisland.gr heet letterlijk "ΔΕ ΣΥΜΦΩΝΩ" — Grieks ontbrak tot dan
  // volledig in deze lijst, dus élke Griekse site liep hierop vast, niet
  // alleen dit ene geval.
  'δε συμφωνώ',
  'δεν συμφωνώ',
  'απόρριψη',
  'απόρριψη όλων',
  'απόρριψη όλων των cookies',
  'απόρριψη cookies',
  'απορρίπτω',
  'απορρίπτω όλα',
  'απορρίψτε όλα',
  'απορρίψτε όλα τα cookies',
  'μόνο απαραίτητα',
  'μόνο τα απαραίτητα',
  'μόνο απαραίτητα cookies',
  'μόνο τα απαραίτητα cookies',
  'απόρριψη μη απαραίτητων cookies',
  'συνέχεια χωρίς αποδοχή',
  'όχι ευχαριστώ',
  // Accentloze varianten: Griekse hoofdletters laten het τόνος (accent)
  // vaak weg — coffeeisland.gr's knop is letterlijk "ΔΕ ΣΥΜΦΩΝΩ" zonder
  // accent op de omega. `.toLowerCase()` voegt dat accent niet terug
  // (bevestigd met een losse test: "ΔΕ ΣΥΜΦΩΝΩ".toLowerCase() geeft
  // "δε συμφωνω", niet "δε συμφωνώ"). Zonder deze regels matcht dus geen
  // enkele Griekse site die z'n knoptekst in hoofdletters zet — in de
  // praktijk de norm voor Griekse UI-knoppen, niet de uitzondering.
  'δε συμφωνω',
  'δεν συμφωνω',
  'απορριψη',
  'απορριψη ολων',
  'απορριψη ολων των cookies',
  'απορριψη cookies',
  'απορριπτω',
  'απορριπτω ολα',
  'απορριψτε ολα',
  'απορριψτε ολα τα cookies',
  'μονο απαραιτητα',
  'μονο τα απαραιτητα',
  'μονο απαραιτητα cookies',
  'μονο τα απαραιτητα cookies',
  'απορριψη μη απαραιτητων cookies',
  'συνεχεια χωρις αποδοχη',
  'οχι ευχαριστω',
  // === Русский (Russian) ===
  // v0.4.13 (27 okt 2026): twee meldingen op één ochtend vanaf hetzelfde
  // Russische IP — rt.pornhub.com (pijplijn: "настроить файлы cookie",
  // [nieuwe taal]) en claude.ai ("Cookie banner doesn't close"). Russisch
  // ontbrak volledig, dus geen enkele Russischtalige banner werd geweigerd.
  // Claude.ai toont "Отклонить" (NL: "Weiger", EN: "Reject"); Pornhub's
  // tweede stap toont "принять только необходимые"-achtige knoppen.
  'отклонить',
  'отклонить все',
  'отклонить всё',
  'отклонить все файлы cookie',
  'отказаться',
  'отказаться от всех',
  'отказаться от всех файлов cookie',
  'отказать',
  'не принимать',
  'не согласен',
  'не согласна',
  'я не согласен',
  'только необходимые',
  'только необходимые файлы cookie',
  'принять только необходимые',
  'только обязательные',
  'принять только обязательные',
  'использовать только необходимые файлы cookie',
  'продолжить без принятия',
  'нет, спасибо',
  // v0.4.15 (rt.pornhub.com, ticket 843p-c3p7, 1 nov 2026): de echte
  // weigerknop daar heet "Принимать только необходимые файлы cookie"
  // (imperfectief "принимать", niet "принять"). Door die mis stapte laag 5
  // in "Настроить файлы cookie", zag toggles die al uit stonden en kende de
  // opslaan-knop "Сохранить и Применить" niet — paneel bleef open.
  // Sinds 1 nov ook remote in rules.json; hier voor de bundel.
  'принимать только необходимые файлы cookie',
  'принимать только необходимые',
  'принять только необходимые файлы cookie',
  'только необходимые cookie',
  'принимать только обязательные',
  // v0.4.15 (gizmodo.com, ticket wwg7-blo7, 4 nov 2026): Sirdata CMP
  // (consentframework.com) toont in laag 1 een kleine knop "Do not accept" /
  // "Niet accepteren" / "Continuer sans accepter" enz. Laag 2 voorkomt de
  // banner op desktop, maar op Android Chrome kwam hij door en laag 5 kende
  // het label niet. Alle 30 Sirdata-locales (buttons.continue + rejectAll).
  // Sinds 4 nov ook remote in rules.json; hier voor de bundel.
  'niet accepteren',
  'no aceptar',
  'non accettare',
  'não aceitar',
  'rejeitar todos',
  'nie akceptuj',
  'odrzuć wszystkie',
  'acceptera inte',
  'avvisa allt',
  'ikke acceptere',
  'afvis alt',
  'afvis alle',
  'en hyväksy',
  'hylkää kaikki',
  'ikke godta',
  'avslå alle',
  'nepřijímat',
  'odmítnout vše',
  'nu acceptați',
  'respingeți toate',
  'να μην γίνει αποδοχή',
  'να μην γινει αποδοχη',
  'не принимаю',
  'nem fogad el',
  'mind elutasítása',
  'kabul etmiyorum',
  'tümünü reddet',
  'не приемам',
  'отхвърлям всичко',
  'ne prihvaćam',
  'odbij sve',
  'neprijímam',
  'odmietnuť všetko',
  'ne sprejmem',
  'zavrni vse',
  'nepriimti',
  'atmesti viską',
  'nepieņemt',
  'atteikt visu',
  'ei nõustu',
  'keeldu kõigest',
  'no accepto',
  'rebutja-ho tot',
  'ez dut onartzen',
  'ukatu dena',
  'non acepto',
  'rexeitar todo',
  'не приймаю',
  'відхилити все',
  // v0.4.21 — weigerknoppen, exacte tekst, overal herkend.
  // Geoogst uit de vertaalbestanden van Klaro, tarteaucitron.js en
  // orestbida/cookieconsent (scripts/keywords/harvest-cmp.py), gefilterd:
  // geen accept-achtige tekst, geen 'meer informatie'-links.
  'descartar todas',
  'ich lehne ab',
  'je refuse',
  'ik weiger',
  'odmawiam',
  'rifiuto',
  'elutasítom',
  '我拒绝',
  'denegar todas las cookies',
  'tüm çerezleri yasaklayın',
  'запретить использование cookies',
  'noraidīt visas',
  'refuzo të gjitha cookies',
  '모두 거부',
  'afvis alle cookies',
  'odmietnuť všetky súbory cookie',
  'zablokuj wszystkie pliki cookies',
  'neka alla cookies',
  'odmítnout všechny cookies',
  'keela kõik küpsised',
  'забрани всички',
  'denega totes les galetes',
  'すべてのクッキーを拒否する',
  'weiger alle cookies',
  'nekt alle informasjonskapsler',
  'alles verwerfen',
  'proíbe todos cookies',
  'odbij sve kolačiće',
  'respinge toate cookie-urile',
  'rifiuta tutti i cookie',
  'kiellä kaikki evästeet',
  'atsisakyti visų slapukų',
  'все відхилити',
  'verbiete alle cookies',
  'deny all cookies',
  'tout rejeter',
  'interdire totes los cookies',
];

/**
 * **Zins-fragmenten** die een weiger-actie aankondigen binnen een langere
 * knoptekst (PASS 1.5).
 *
 * Aanleiding (#refurbishedstore.de, 2026-08-14): sommige custom banners
 * zetten de weiger-actie niet op een knop met het woord "Ablehnen", maar op
 * een hele zin:
 *
 *   "Sie möchten diese Cookies nicht akzeptieren? Dann können Sie diese
 *    hier ablehnen."
 *
 * De exact-match van PASS 1 mist die per definitie. Substring-matching op
 * losse woorden ("reject") is te riskant, daarom matchen we op fragmenten
 * die alléén in een weiger-formulering voorkomen — en dan nog uitsluitend:
 *   - binnen een cookie-banner-container (isInCookieBanner), én
 *   - op een écht knop-achtig element (geen link die wegnavigeert), én
 *   - op teksten korter dan MAX_PHRASE_TEXT_LENGTH (een knop, geen alinea).
 *
 * Zie finder.ts PASS 1.5 voor die vangrails.
 */
export const REJECT_PHRASES: readonly string[] = [
  // === Nederlands ===
  'hier weigeren',
  'ze hier weigeren',
  'hier afwijzen',
  'niet accepteren?',
  'hier weigeren.',
  // === Deutsch ===
  'hier ablehnen',
  'diese hier ablehnen',
  'nicht akzeptieren?',
  // === English ===
  'refuse them here',
  'reject them here',
  'decline them here',
  'reject them below',
  // === Français ===
  'les refuser ici',
  'refuser ici',
  // === Español ===
  'rechazarlas aquí',
  'rechazarlos aquí',
  // === Italiano ===
  'rifiutarli qui',
  'rifiutarle qui',
];

/**
 * **Ambigue** reject-keywords — woorden die OOK een weiger-actie kunnen
 * betekenen, maar in andere contexten gewone form-acties zijn.
 *
 * "Opslaan" / "Save" alleen klikken zou false positives geven op contact-
 * formulieren, instellingenpagina's, etc. Daarom gebruiken we deze lijst
 * alléén in combinatie met `isInCookieBanner()` — context-aware match.
 *
 * Voorbeeld: MediaMarkt's banner heeft alleen "Opslaan" + "Alles accepteren".
 * "Opslaan" slaat de default-OFF selectie op = effectief weigeren.
 */
export const AMBIGUOUS_REJECT_KEYWORDS: readonly string[] = [
  // Nederlands
  'opslaan',
  'opslaan + sluiten',
  'opslaan en sluiten',
  'opslaan & sluiten',
  'voorkeuren opslaan',
  'instellingen opslaan',
  'selectie opslaan',
  'keuzes opslaan',
  'mijn keuzes opslaan',
  'mijn keuze opslaan',
  'instellingen bewaren',
  'bevestigen',
  'bevestig keuze',
  'bevestig mijn keuze',
  'bevestigen + sluiten',
  'bevestigen en sluiten',
  // English
  'save',
  'save and close',
  'save & close',
  'save + close',
  'save preferences',
  'save settings',
  'save selection',
  'save my choices',
  'save my preferences',
  'save my selection',
  'confirm',
  'confirm choices',
  'confirm and close',
  'confirm my choices',
  'confirm my selection',
  // v0.4.16 (portal.newdaycards.com): laag-2-knop die de default-OFF
  // selectie opslaat.
  'confirm current selection',
  'confirm selection',
  'confirm settings',
  'confirm preferences',
  'save current selection',
  // Deutsch
  'speichern',
  'einstellungen speichern',
  'auswahl speichern',
  // Français
  'enregistrer',
  'enregistrer mes choix',
  // Español
  'guardar',
  'guardar preferencias',
  // Italiano
  'salva',
  'salva preferenze',
  'salva impostazioni',
  'salva le preferenze',
  'salva selezione',
  // Русский (v0.4.15, rt.pornhub.com: tweede stap sluit af met
  // "Сохранить и Применить" — toggles staan daar standaard uit)
  'сохранить',
  'сохранить и применить',
  'сохранить настройки',
  'сохранить выбор',
  'сохранить и закрыть',
  'подтвердить',
  'подтвердить выбор',
  'подтвердить мой выбор',
  // v0.4.21 — losse werkwoorden (weigeren/opslaan): alleen binnen een cookiebanner.
  // Geoogst uit de vertaalbestanden van Klaro, tarteaucitron.js en
  // orestbida/cookieconsent (scripts/keywords/harvest-cmp.py), gefilterd:
  // geen accept-achtige tekst, geen 'meer informatie'-links.
  'odbij',
  'avslå',
  'rebutja',
  'одбиј',
  'afvis',
  'renunță',
  'απόρριπτω',
  'refusi',
  'hylkää',
  'recusar',
  'reddet',
  'avböj',
  '禁用',
  'kaydet',
  'saglabāt',
  'enregistrar',
  'ruaj',
  '저장하기',
  'gem',
  'uložiť',
  'zapisz',
  'spara',
  'uložit',
  'salvesta',
  'запазване',
  'desar',
  'mentés',
  'حفظ',
  '保存',
  'lưu',
  'lagre',
  'späicheren',
  'spremi',
  'salvare',
  'tallenna',
  'išsaugoti',
  'αποθήκευση',
  'зберегти',
  'sauvegarder les préférences',
  'حفظ التفضيلات',
];

/**
 * v0.4.19 — bezwaarlaag. Knoppen waarmee je in één keer bezwaar maakt tegen
 * verwerking op basis van "gerechtvaardigd belang" of tegen metingen die
 * zonder toestemming mogen (VK sinds feb 2026: statistiek-uitzondering met
 * verplichte bezwaarmogelijkheid; Raadsvoorstel Digital Omnibus: bereiks-
 * meting). Exacte match, alleen in cookie-context, en alleen als de
 * gebruiker de bezwaarlaag aan heeft staan (standaard aan).
 *
 * Bewust alleen "alles"-varianten: per-vendor-knoppen ("Object" naast elke
 * partij) zouden maar één partij raken.
 *
 * Een bezwaarknop sluit de banner meestal niet: na de klik scant laag 5
 * opnieuw met de ontspannen context, zodat "Opslaan"/"Bevestigen" daarna
 * via AMBIGUOUS_REJECT_KEYWORDS gevonden wordt.
 */
export const OBJECT_KEYWORDS: readonly string[] = [
  // English (InMobi/Quantcast Choice, Sourcepoint, Didomi)
  'object all',
  'object to all',
  'object to all legitimate interests',
  'object to legitimate interests',
  // Nederlands
  'bezwaar tegen alles',
  'overal bezwaar tegen maken',
  'bezwaar maken tegen alles',
  'bezwaar maken tegen alle',
  // Deutsch
  'allen widersprechen',
  'alle widersprechen',
  'berechtigtem interesse widersprechen',
  // Français
  "s'opposer à tout",
  "m'opposer à tout",
  // Español
  'oponerse a todo',
  // Italiano
  'opponiti a tutto',
  'opporsi a tutto',
];

/**
 * Knoppen die naar een tweede-stap-paneel leiden waar we daadwerkelijk
 * kunnen weigeren. Sites met dark patterns (zoals fok.nl) verstoppen
 * de reject-actie achter een "Meer opties"-knop in plaats van 'm
 * direct in de banner te zetten.
 *
 * Strategie bij geen direct match: klik step-into → wacht op nieuwe
 * paneel-state → run normale finder opnieuw, vind nu de save/reject-knop
 * (vermoedelijk via AMBIGUOUS_REJECT_KEYWORDS + banner-context).
 *
 * Net als ambigue keywords: alleen klikken in cookie-context, anders
 * krijg je false positives op "Settings" / "Preferences" links elders.
 */
export const STEP_INTO_KEYWORDS: readonly string[] = [
  // Nederlands
  'meer opties',
  'voorkeuren instellen',
  'cookie-instellingen',
  'cookie instellingen',
  'instellingen aanpassen',
  'aanpassen',
  'beheren',
  'meer details',
  // English
  'more options',
  'manage settings',
  'manage preferences',
  'manage options',
  'manage cookies',
  // v0.4.16 (portal.newdaycards.com, melding 8 nov 2026): eigen CMP met
  // "Accept all cookies" + "Manage cookie settings" op laag 1; laag 2 heeft
  // default-OFF toggles en "Confirm current selection" (= weigeren).
  'manage cookie settings',
  'manage cookie preferences',
  'manage my cookie settings',
  'manage my cookies',
  'cookie settings',
  'cookie preferences',
  'customize',
  'customise',
  'show purposes',
  'show details',
  'show preferences',
  // Deutsch
  'mehr optionen',
  'einstellungen',
  'einstellungen anpassen',
  'individuelle einstellungen',
  'cookie-einstellungen',
  // Français
  "plus d'options",
  'paramètres',
  'paramètres des cookies',
  'personnaliser',
  'gérer mes choix',
  // Italiano
  'più opzioni',
  'impostazioni cookie',
  'personalizza',
  // v0.4.20 (altrosonno.it, Wix-consentbanner): alleen "Impostazioni" op de
  // eerste laag; het paneel daarachter heeft toggles die standaard uit staan
  // plus "Salva". Zelfde patroon als 'einstellungen' en 'paramètres'.
  'impostazioni',
  'impostazioni dei cookie',
  'gestisci preferenze',
  'gestisci le preferenze',
  'gestisci cookie',
  // Ελληνικά (v0.4.3, 14 sep 2026 — zie REJECT_KEYWORDS-toelichting)
  'ρυθμίσεις',
  'ρυθμίσεις cookies',
  'διαχείριση προτιμήσεων',
  'διαχείριση cookies',
  'περισσότερες επιλογές',
  'προσαρμογή',
  // accentloze varianten (hoofdletter-knoppen)
  'ρυθμισεις',
  'ρυθμισεις cookies',
  'διαχειριση προτιμησεων',
  'διαχειριση cookies',
  'περισσοτερες επιλογες',
  'προσαρμογη',
  // Русский (v0.4.13, 27 okt 2026 — rt.pornhub.com: "Настроить файлы cookie")
  'настроить',
  'настроить файлы cookie',
  'настройки',
  'настройки cookie',
  'настройки файлов cookie',
  'управление файлами cookie',
  'больше опций',
  'дополнительные настройки',
  // v0.4.21 — instellingenknoppen.
  // Geoogst uit de vertaalbestanden van Klaro, tarteaucitron.js en
  // orestbida/cookieconsent (scripts/keywords/harvest-cmp.py), gefilterd:
  // geen accept-achtige tekst, geen 'meer informatie'-links.
  'quiero elegir',
  '让我来选',
  'lassen sie mich wählen',
  'laissez-moi choisir',
  'me daissar causir',
  'pozwól mi wybrać',
  'laat me kiezen',
  'deixe-me escolher',
  'lasciatemi scegliere',
  'let me choose',
  'quero elixir',
  'personalizar',
  'kişiselleştirmek',
  'персонализировать',
  'pielāgot',
  'personalizo',
  '설정 변경',
  'tilpas',
  'prispôsobiť',
  'personalizacja',
  'personifiera',
  'přizpůsobit',
  'isikupärasta',
  'ще избирам',
  'personalitzar',
  'beállítások',
  'تخصيص',
  'カスタマイズする',
  'personaliseer',
  'personaliser',
  '个性化',
  'personaliséieren',
  'personaliziraj',
  'personalizați',
  'personoi',
  'suasmeninkite',
  'εξατομίκευση',
  'налаштувати',
  'personalisieren',
  'personalize',
  'gérer les préférences',
  'einstellungen verwalten',
  'gestionar preferencias',
  'إدارة التفضيلات',
];

/**
 * Context-woorden die wijzen op een cookie-banner.
 *
 * Als een element binnen een `position:fixed/sticky` container zit
 * waarvan de tekst één van deze woorden bevat, dan classificeren we
 * 'm als "in een cookie-banner" — en mogen we ambigue keywords klikken.
 */
export const COOKIE_CONTEXT_WORDS: readonly string[] = [
  'cookie',
  'cookies',
  'consent',
  'privacy',
  'toestemming',
  'voorkeur',
  'voorkeuren',
  'gdpr',
  'avg',
  'datenschutz',
  'confidentialité',
  // Ελληνικά (v0.4.3, 14 sep 2026)
  'απόρρητο',
  'συγκατάθεση',
  'προτιμήσεις',
  // accentloze varianten
  'απορρητο',
  'συγκαταθεση',
  'προτιμησεις',
  // Русский (v0.4.13) — "cookie" staat meestal al in Latijns schrift in de
  // Russische tekst ("файлы cookie"), dit vangt de gevallen zonder.
  'куки',
  'конфиденциальность',
  'согласие',
];

/**
 * **Taalonafhankelijke** attribuut-hints (id/class/data-*) voor de reject-knop.
 *
 * v0.4.4 (sep 2026, structurele opvolging van de Griekse fix): CMP-vendors
 * programmeren hun knoppen bijna altijd in het Engels, ook als de zichtbare
 * tekst gelokaliseerd is. coffeeisland.gr's "Cookie Control" (Civic UK) zet
 * de weiger-knop op `.ccc-reject-button` terwijl de zichtbare tekst Grieks is
 * ("ΔΕ ΣΥΜΦΩΝΩ"). Een matcher op deze attributen werkt daardoor voor élke
 * taal tegelijk, zonder dat we per taal een woordenlijst hoeven te bouwen —
 * dat is het echte antwoord op "morgen is het Albanië, overmorgen Vietnam".
 *
 * Twee tiers, dezelfde asymmetrie als tekst-matching:
 *
 *   WORD_HINTS — losse tokens, pas gematcht NADAT id/class gesplitst zijn op
 *   kebab-case/camelCase/snake_case-grenzen (zie finder.ts readAttributeTokens).
 *   Bewust kort en generiek genoeg dat elk token exact zo'n woord IS, nooit
 *   een toevallige substring van iets anders.
 *
 *   COMPACT_HINTS — substring-check op de ruwe, ongesplitste attribuutstring.
 *   Vangt CMP's die geen scheidingstekens gebruiken (class="rejectall" zonder
 *   dash/camelCase). Bewust langere, samengestelde fragmenten om een
 *   toevallige match te voorkomen.
 *
 * Bewust NIET opgenomen als los WORD_HINT: "necessary"/"essential" — OneTrust
 * en vergelijkbare CMP's gebruiken id="necessary" ook voor de (altijd-aan)
 * toggle van de noodzakelijke-cookies-categorie, niet voor de weiger-knop.
 * Dat woord staat alleen in de veiligere, samengestelde COMPACT_HINTS.
 */
export const ATTRIBUTE_REJECT_WORD_HINTS: readonly string[] = [
  'reject',
  'decline',
  'deny',
  'refuse',
];

export const ATTRIBUTE_REJECT_COMPACT_HINTS: readonly string[] = [
  'rejectall',
  'denyall',
  'declineall',
  'refuseall',
  'onlynecessary',
  'necessaryonly',
  'onlyessential',
  'essentialonly',
  'rejectcookies',
  'denycookies',
  'declinecookies',
  'cookiereject',
  'cmpreject',
  'consentreject',
];

/**
 * Guard: als dezelfde tokenset ook een accept-hint bevat, matchen we niet —
 * een class als "accept-and-reject-toggle" is te ambigu om blind te
 * vertrouwen. Bewust conservatief: liever een gemiste banner dan een per
 * ongeluk geaccepteerde.
 */
export const ATTRIBUTE_ACCEPT_GUARD_WORDS: readonly string[] = [
  'accept',
  'agree',
  'allow',
  'consent',
];

/**
 * v0.4.21 — taalonafhankelijke herkenning van de twee knoppen die achter
 * bijna elke "verstopte" weigering zitten: "instellingen" (step-into) en
 * "opslaan" (na het paneel). Zelfde gedachte als de reject-hints hierboven:
 * cookiesoftware noemt knoppen in de code in het Engels, ook als de tekst op
 * het scherm Italiaans of Grieks is. Aanleiding: altrosonno.it (Wix), waar
 * `data-hook="consent-banner-settings-button"` en
 * `"consent-banner-settings-save-button"` het hele verhaal vertelden.
 *
 * Losse woorden ('settings', 'save') zijn te generiek om alleen te staan:
 * een woord-hint telt pas als hetzelfde element óók een cookie-contexttoken
 * draagt (ATTRIBUTE_CONSENT_CONTEXT_TOKENS). De samengestelde COMPACT-hints
 * zijn specifiek genoeg om zonder context te matchen. Daarnaast blijven de
 * gewone vangrails gelden: zichtbaar, veilig om te klikken (geen link die
 * wegnavigeert) en binnen een cookiebanner.
 */
export const ATTRIBUTE_CONSENT_CONTEXT_TOKENS: readonly string[] = [
  'cookie',
  'cookies',
  'consent',
  'cmp',
  'gdpr',
  'privacy',
  'cookiebar',
  'cookielaw',
  'cky',
  'cmplz',
  'onetrust',
  'ot',
  'usercentrics',
  'didomi',
  'brlbs',
];

export const ATTRIBUTE_STEP_INTO_WORD_HINTS: readonly string[] = [
  'settings',
  'setting',
  'preferences',
  'preference',
  'prefs',
  'customize',
  'customise',
  'customization',
  'manage',
  'configure',
  'personalize',
  'personalise',
];

export const ATTRIBUTE_STEP_INTO_COMPACT_HINTS: readonly string[] = [
  'cookiesettings',
  'consentsettings',
  'privacysettings',
  'cookiepreferences',
  'consentpreferences',
  'privacypreferences',
  'managecookies',
  'manageconsent',
  'managepreferences',
  'managesettings',
  'customizecookies',
  'customiseconsent',
  'customizeconsent',
  'showsettings',
  'opensettings',
  'showpreferences',
  'openpreferences',
  'moreoptions',
];

// Bewust NIET 'apply': Wix noemt z'n accepteerknop
// data-hook="consent-banner-apply-button" (gevonden met de testpagina's
// van v0.4.21 — de eerste versie klikte daardoor op accepteren).
export const ATTRIBUTE_SAVE_WORD_HINTS: readonly string[] = [
  'save',
  'confirm',
  'submit',
];

export const ATTRIBUTE_SAVE_COMPACT_HINTS: readonly string[] = [
  'savesettings',
  'savepreferences',
  'saveconsent',
  'savechoices',
  'savemychoices',
  'saveselection',
  'confirmchoices',
  'confirmselection',
  'confirmmychoices',
  'settingssave',
  'preferencessave',
  'saveandclose',
  'saveandexit',
];

/**
 * Tokens die een knop uitsluiten als step-into- of opslaan-kandidaat: hij
 * accepteert, sluit of weigert al (weigeren komt eerder aan de beurt).
 * 'consent' staat hier bewust níét in — dat is juist contextwoord.
 */
const ATTRIBUTE_STEP_SAVE_EXCLUDE: readonly string[] = [
  'accept',
  'agree',
  'allow',
  'acceptall',
  'allowall',
  'close',
  'dismiss',
  'reject',
  'decline',
  'deny',
  'refuse',
];

function attrCompactMatch(tokens: string[], raw: string, hints: readonly string[]): boolean {
  const candidates = [raw.toLowerCase(), tokens.join('')].filter((s) => s.length > 0);
  return hints.some((hint) => candidates.some((c) => c.includes(hint)));
}

function attrWordMatchWithContext(tokens: string[], words: readonly string[]): boolean {
  if (tokens.some((t) => ATTRIBUTE_STEP_SAVE_EXCLUDE.includes(t))) return false;
  // "confirm-all", "save-all": vaak accepteren in vermomming.
  if (tokens.includes('all')) return false;
  if (!tokens.some((t) => words.includes(t))) return false;
  return tokens.some((t) => ATTRIBUTE_CONSENT_CONTEXT_TOKENS.includes(t));
}

/** v0.4.21: is dit (op grond van id/class/data-*) een "instellingen"-knop? */
export function isStepIntoAttributeHint(tokens: string[], raw: string): boolean {
  if (tokens.length === 0 && !raw) return false;
  if (tokens.some((t) => ATTRIBUTE_STEP_SAVE_EXCLUDE.includes(t))) return false;
  // Opslaan gaat voor: "settings-save" is een opslaanknop, geen step-into.
  if (isSaveAttributeHint(tokens, raw)) return false;
  return (
    attrCompactMatch(tokens, raw, ATTRIBUTE_STEP_INTO_COMPACT_HINTS) ||
    attrWordMatchWithContext(tokens, ATTRIBUTE_STEP_INTO_WORD_HINTS)
  );
}

/** v0.4.21: is dit (op grond van id/class/data-*) een "opslaan"-knop? */
export function isSaveAttributeHint(tokens: string[], raw: string): boolean {
  if (tokens.length === 0 && !raw) return false;
  if (tokens.some((t) => ATTRIBUTE_STEP_SAVE_EXCLUDE.includes(t))) return false;
  return (
    attrCompactMatch(tokens, raw, ATTRIBUTE_SAVE_COMPACT_HINTS) ||
    attrWordMatchWithContext(tokens, ATTRIBUTE_SAVE_WORD_HINTS)
  );
}

/**
 * v0.4.21 — alleen als UITSLUITING bij de vormherkenning van het paneel
 * (finder.ts findStructuralSaveButton): een knop wiens tekst hierop lijkt,
 * is nooit "de enige opslaanknop". Een te ruime lijst kost hooguit een
 * gemiste weigering, nooit een verkeerde klik. Substring, lowercase.
 */
export const ACCEPT_GUARD_FRAGMENTS: readonly string[] = [
  'accept', 'akzept', 'accett', 'acept', 'aceit', 'aanvaard', 'akkoord',
  'agree', 'allow', 'erlaub', 'zulassen', 'zustimm', 'einverstanden',
  'consent', 'autoris', 'toestaan', 'alles toe', 'alle toe', 'ok', 'got it',
  'godta', 'godkänn', 'godkend', 'hyväksy', 'sallin', 'kabul', 'zgadzam',
  'akceptuj', 'zezwól', 'souhlas', 'přijm', 'súhlas', 'prijať', 'elfogad',
  'engedélyez', 'accep', 'prihvat', 'sprejmi', 'принять', 'приня', 'соглас',
  'разреш', 'прийня', 'погоджуюсь', 'αποδοχ', 'συμφων', 'αποδέχ', '同意',
  '接受', '承諾', '許可', '동의', '수락', 'قبول', 'موافق', 'אישור', 'מסכים',
  'स्वीकार', 'ยอมรับ', 'chấp nhận', 'đồng ý', 'terima', 'setuju', 'izinkan',
];

export function looksLikeAcceptText(text: string): boolean {
  const lower = text.toLowerCase();
  return ACCEPT_GUARD_FRAGMENTS.some((f) =>
    // 'ok' alleen als los woord, anders matcht 'cookie'/'bookmark'.
    f === 'ok' ? /(^|[^a-z])ok([^a-z]|$)/.test(lower) : lower.includes(f),
  );
}

/**
 * Runtime-extensies vanuit remote rule-set (zie src/lib/rules/).
 *
 * Bundled keywords blijven de baseline; remote keywords worden additief
 * gemerged. Dit laat ons nieuwe site-varianten ondersteunen zonder
 * Chrome Web Store-release.
 *
 * Set door `setRemoteKeywords()` aan het begin van een content-script
 * draaien. Default leeg.
 */
let remoteRejectKeywords: string[] = [];
let remoteAmbiguousKeywords: string[] = [];
let remoteStepIntoKeywords: string[] = [];
let remoteRejectPhrases: string[] = [];
let remoteContextWords: string[] = [];
let remoteAttributeWordHints: string[] = [];
let remoteAttributeCompactHints: string[] = [];
let remoteObjectKeywords: string[] = [];

/** Eén set remote keyword-velden — zelfde vorm als RemoteAutoclickFields in rules/types.ts. */
interface RemoteKeywordFields {
  rejectKeywords?: string[];
  ambiguousKeywords?: string[];
  stepIntoKeywords?: string[];
  rejectPhrases?: string[];
  contextWords?: string[];
  attributeWordHints?: string[];
  attributeCompactHints?: string[];
  /** v0.4.19: extra bezwaarknoppen, zie OBJECT_KEYWORDS. */
  objectKeywords?: string[];
}

/**
 * v0.4.5 (fix #3, security-audit 2026-09-16): true als `ruleHost` van
 * toepassing is op `currentHost` — exacte match, of `currentHost` is een
 * subdomein van `ruleHost` (bv. regel `"example.com"` geldt ook voor
 * `"www.example.com"`). Nooit andersom: een regel op een subdomein geldt
 * niet voor de apex. Case-insensitive, zoals de rest van deze module.
 */
export function isHostRuleMatch(currentHost: string, ruleHost: string): boolean {
  const h = currentHost.toLowerCase().trim();
  const r = ruleHost.toLowerCase().trim();
  if (!h || !r) return false;
  return h === r || h.endsWith(`.${r}`);
}

/**
 * Injecteer remote keywords. Roep aan vanuit content scripts ná het lezen
 * van de gecachde rules uit chrome.storage.local.
 *
 * Inputs worden genormaliseerd (lowercase + whitespace) en gefilterd op
 * non-empty strings. `contextWords`/`attribute*Hints` gebruiken dezelfde
 * normalize() als de andere velden — voor attribuut-hints is dat vooral
 * de lowercase-stap die telt, tokens hebben toch al geen spaties.
 *
 * `currentHost` (optioneel, meestal `location.hostname`): als gezet, worden
 * ook de `hostRules`-entries die op deze host matchen (zie
 * `isHostRuleMatch()`) meegenomen — additief bovenop de globale velden.
 * Zonder `currentHost` (zoals de Phase 2B/2C-analyzer, die host-onafhankelijk
 * draait) worden alleen de globale velden gebruikt; host-scoped regels
 * blijven dan ongebruikt, wat veilig is (ze zijn per definitie een subset
 * van wat al globaal toegestaan zou zijn als de host niet bekend is).
 */
export function setRemoteKeywords(
  rules: RemoteKeywordFields & { hostRules?: Record<string, RemoteKeywordFields> },
  currentHost?: string,
): void {
  const merged: RemoteKeywordFields = {
    rejectKeywords: [...(rules.rejectKeywords ?? [])],
    ambiguousKeywords: [...(rules.ambiguousKeywords ?? [])],
    stepIntoKeywords: [...(rules.stepIntoKeywords ?? [])],
    rejectPhrases: [...(rules.rejectPhrases ?? [])],
    contextWords: [...(rules.contextWords ?? [])],
    attributeWordHints: [...(rules.attributeWordHints ?? [])],
    attributeCompactHints: [...(rules.attributeCompactHints ?? [])],
    objectKeywords: [...(rules.objectKeywords ?? [])],
  };

  if (currentHost && rules.hostRules) {
    for (const [ruleHost, fields] of Object.entries(rules.hostRules)) {
      if (!isHostRuleMatch(currentHost, ruleHost)) continue;
      merged.rejectKeywords!.push(...(fields.rejectKeywords ?? []));
      merged.ambiguousKeywords!.push(...(fields.ambiguousKeywords ?? []));
      merged.stepIntoKeywords!.push(...(fields.stepIntoKeywords ?? []));
      merged.rejectPhrases!.push(...(fields.rejectPhrases ?? []));
      merged.contextWords!.push(...(fields.contextWords ?? []));
      merged.attributeWordHints!.push(...(fields.attributeWordHints ?? []));
      merged.attributeCompactHints!.push(...(fields.attributeCompactHints ?? []));
      merged.objectKeywords!.push(...(fields.objectKeywords ?? []));
    }
  }

  remoteRejectPhrases = merged.rejectPhrases!.map(normalize).filter((s) => s.length > 0);
  remoteRejectKeywords = merged.rejectKeywords!.map(normalize).filter((s) => s.length > 0);
  remoteAmbiguousKeywords = merged.ambiguousKeywords!.map(normalize).filter((s) => s.length > 0);
  remoteStepIntoKeywords = merged.stepIntoKeywords!.map(normalize).filter((s) => s.length > 0);
  remoteContextWords = merged.contextWords!.map(normalize).filter((s) => s.length > 0);
  remoteAttributeWordHints = merged.attributeWordHints!.map(normalize).filter((s) => s.length > 0);
  remoteAttributeCompactHints = merged.attributeCompactHints!.map(normalize).filter((s) => s.length > 0);
  remoteObjectKeywords = merged.objectKeywords!.map(normalize).filter((s) => s.length > 0);
}

/**
 * Normaliseert een tekst voor matching.
 * - lowercase
 * - trim whitespace aan begin/eind
 * - multi-space → single space
 * - verwijdert non-breaking spaces, tabs, newlines
 */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    // v0.4.19: typografische apostrof ("Je n’accepte rien") = gewone.
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    // v0.4.19: sierpijlen voor of na het label ("Continuer sans accepter →",
    // francetvinfo.fr) horen niet bij de tekst.
    .replace(/^[\u2192\u203a\u00bb\u2794\u279c>]+\s*/, '')
    .replace(/\s*[\u2192\u203a\u00bb\u2794\u279c>]+$/, '');
}

/**
 * Returns true als de genormaliseerde tekst exact één van de
 * STRICT reject-keywords is. Geen substring-match — te veel false positives.
 *
 * Checkt zowel bundled als remote keywords (set via setRemoteKeywords).
 */
export function isRejectText(text: string): boolean {
  const normalized = normalize(text);
  if (!normalized) return false;
  return (
    REJECT_KEYWORDS.includes(normalized) ||
    remoteRejectKeywords.includes(normalized)
  );
}

/**
 * Returns true als de (genormaliseerde) tekst één van de REJECT_PHRASES
 * bevat — substring-match, bedoeld voor knoppen waarvan de tekst een hele
 * zin is. Caller MOET zelf de vangrails uit finder.ts PASS 1.5 toepassen
 * (knop-achtig element, geen navigerende link, lengtelimiet, banner-context).
 */
export function containsRejectPhrase(text: string): boolean {
  const normalized = normalize(text);
  if (!normalized) return false;
  return (
    REJECT_PHRASES.some((phrase) => normalized.includes(phrase)) ||
    remoteRejectPhrases.some((phrase) => normalized.includes(phrase))
  );
}

/**
 * Returns true als de tekst exact één van de AMBIGUE reject-keywords is.
 * Caller moet dan zelf nog `isInCookieBanner()` checken voor we klikken.
 */
export function isAmbiguousRejectText(text: string): boolean {
  const normalized = normalize(text);
  if (!normalized) return false;
  return (
    AMBIGUOUS_REJECT_KEYWORDS.includes(normalized) ||
    remoteAmbiguousKeywords.includes(normalized)
  );
}

/**
 * v0.4.19: returns true als de tekst exact één van de bezwaar-keywords is.
 * Caller checkt zelf nog `isInCookieBanner()`.
 */
export function isObjectText(text: string): boolean {
  const normalized = normalize(text);
  if (!normalized) return false;
  return OBJECT_KEYWORDS.includes(normalized) || remoteObjectKeywords.includes(normalized);
}

/**
 * Returns true als de tekst exact één van de step-into keywords is.
 * Caller checkt zelf nog `isInCookieBanner()` — net als ambiguous.
 */
export function isStepIntoText(text: string): boolean {
  const normalized = normalize(text);
  if (!normalized) return false;
  return (
    STEP_INTO_KEYWORDS.includes(normalized) ||
    remoteStepIntoKeywords.includes(normalized)
  );
}

/**
 * Returns true als de gegeven tekst minstens één cookie-context-woord
 * bevat (substring-match, case-insensitive). Checkt zowel bundled als
 * remote context-woorden (nieuwe taal-context-woorden kunnen zo remote
 * bijgeleverd worden, net als de andere keyword-tiers).
 */
export function hasCookieContext(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    COOKIE_CONTEXT_WORDS.some((word) => lower.includes(word)) ||
    remoteContextWords.some((word) => lower.includes(word))
  );
}

/**
 * Returns true als de gegeven attribuut-tokens (al gesplitst op
 * kebab-case/camelCase/snake_case-grenzen door finder.ts) of de ruwe
 * ongesplitste attribuutstring een taalonafhankelijke reject-hint bevatten.
 *
 * Zie de uitgebreide toelichting bij ATTRIBUTE_REJECT_WORD_HINTS hierboven
 * voor de rationale en de twee-tiers-aanpak.
 */
export function isRejectAttributeHint(tokens: string[], raw: string): boolean {
  if (tokens.length === 0 && !raw) return false;

  // Compact-check op zowel de ruwe string (vangt géén-scheidingsteken-vorm,
  // "rejectall") als de losse tokens aan elkaar geplakt (vangt kebab-case/
  // snake_case/camelCase-vormen met scheidingstekens ertussen, zoals
  // "necessary-only" → tokens ['necessary','only'] → 'necessaryonly').
  // Allebei zijn substring-checks tegen bewust samengestelde, specifieke
  // fragmenten — geen los woord — dus het risico op een toevallige match
  // blijft laag.
  //
  // v0.4.13 (27 okt 2026): deze check staat nu VÓÓR de accept-guard. Tot
  // 0.4.12 stond hij erna, en dat maakte 'consentreject' onbereikbaar:
  // claude.ai zet `data-testid="consent-reject"` op z'n weiger-knop, dat
  // wordt tokens ['consent','reject'], en 'consent' staat in de guard — dus
  // de knop werd afgewezen vóór de compact-hint aan de beurt kwam. Een
  // Russische gebruiker (knoptekst "Отклонить", toen nog geen keyword)
  // meldde "Cookie banner doesn't close". De compact-hints zijn bewust
  // specifiek genoeg om zonder guard te mogen matchen; de guard blijft
  // gelden voor de losse woord-hints, waar hij voor bedoeld is.
  const normalizedRaw = raw.toLowerCase();
  const joinedTokens = tokens.join('');
  const compactCandidates = [normalizedRaw, joinedTokens].filter((s) => s.length > 0);
  const compactMatch =
    ATTRIBUTE_REJECT_COMPACT_HINTS.some((hint) =>
      compactCandidates.some((c) => c.includes(hint)),
    ) ||
    remoteAttributeCompactHints.some((hint) =>
      compactCandidates.some((c) => c.includes(hint)),
    );
  if (compactMatch) return true;

  const hasAcceptGuard = tokens.some((t) =>
    ATTRIBUTE_ACCEPT_GUARD_WORDS.includes(t),
  );
  if (hasAcceptGuard) return false;

  return tokens.some(
    (t) =>
      ATTRIBUTE_REJECT_WORD_HINTS.includes(t) ||
      remoteAttributeWordHints.includes(t),
  );
}
