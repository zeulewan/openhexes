import { App } from 'game/app.js';
import { LANGS, lang, setLang, t, translateDictionary } from 'game/i18n.js';
import { cachedDeviceDictionary } from 'game/i18n/device.js';
import { h, s, storage } from 'game/ui/dom.js';
import { creditLine, showHelp } from 'game/ui/help.js';
import { controlIcon } from 'game/ui/controlIcons.js';
import { accountBadge, personalSettings } from 'game/ui/personal.js';
import * as languages from 'game/ui/languagePicker.js';
import { flagImg } from 'game/ui/flag.js';

// The public page uses server room totals. Older games import these hooks
// for device reports. The homepage import map replaces only that module.
export function initializeUsage() {}
export function usageInvitation() { return null; }
export function usageSetting() { return null; }

const app = document.getElementById('app');
const tagline = document.getElementById('tagline');
const links = document.getElementById('settings-links').content;
const downloads = document.getElementById('downloads');
const home = new URL(location.href);
const isInvitation = home.searchParams.has('sala') || home.searchParams.has('mapa');
const devKey = 'openhexes.developerMode';
// Menu copy is bundled with the site so changing the homepage language
// works even on browsers without an on-device translator.
const homeCopy = {
  "en": {
    "name": "English", "translate": "Translate the game on this device",
    "free": "Fully free and open source", "players": "Online board game for 2–8 players",
    "guide": "Game guide", "support": "Support", "privacy": "Privacy",
    "store": "Join the beta on TestFlight", "apk": "Download Android APK",
    "login": "Log in", "account": "Account", "settings": "Settings", "appearance": "Appearance",
    "help": "How to play", "developer": "Developer mode", "show": "Show password", "hide": "Hide password",
    "rule": "Use 3–{max} letters, digits, underscores or hyphens and a password of 8–128 characters.",
    "online": "Play online", "local": "Play local", "demo": "Watch a bot game", "editor": "Map editor",
    "language": "Language", "close": "Close", "fallback": "The game is in English.",
    "username": "Username", "password": "Password", "signup": "Create account", "resume": "Resume game",
    "recovery": "No email or password recovery. Keep your password safe.",
    "round": "round {n}", "back": "Back to room {code}", "reopen": "Reopen room {code}",
    "closeRoom": "Close that room for good", "unavailable": "Translation is unavailable for this language."
  },
  "es": {
    "name": "Español", "translate": "Traducir la partida en este dispositivo",
    "free": "Totalmente gratis y de código abierto", "players": "Juego de mesa en línea para 2 a 8 jugadores",
    "guide": "Guía del juego", "support": "Ayuda y contacto", "privacy": "Privacidad",
    "store": "Únete a la beta en TestFlight", "apk": "Descargar el APK para Android",
    "login": "Iniciar sesión", "account": "Cuenta", "settings": "Ajustes", "appearance": "Apariencia",
    "help": "Cómo se juega", "developer": "Modo de desarrollador", "show": "Mostrar contraseña", "hide": "Ocultar contraseña",
    "rule": "Usa de 3 a {max} letras, dígitos, guiones bajos o guiones y una contraseña de 8 a 128 caracteres.",
    "online": "Jugar online", "local": "Jugar en local", "demo": "Ver una partida de bots", "editor": "Editor de mapas",
    "language": "Idioma", "close": "Cerrar", "fallback": "La partida se juega en inglés.",
    "username": "Nombre de usuario", "password": "Contraseña", "signup": "Crear cuenta", "resume": "Continuar partida",
    "recovery": "No se usa correo electrónico ni se puede recuperar la contraseña. Guárdala en un lugar seguro.",
    "round": "ronda {n}", "back": "Volver a la sala {code}", "reopen": "Reabrir la sala {code}",
    "closeRoom": "Cerrar la sala definitivamente", "unavailable": "La traducción no está disponible para este idioma."
  },
  "pt": {
    "name": "Português", "translate": "Traduzir o jogo neste dispositivo",
    "free": "Totalmente grátis e de código aberto", "players": "Jogo de tabuleiro online para 2 a 8 jogadores",
    "guide": "Guia do jogo", "support": "Suporte", "privacy": "Privacidade",
    "store": "Participe do beta no TestFlight", "apk": "Baixar o APK para Android",
    "login": "Entrar", "account": "Conta", "settings": "Configurações", "appearance": "Aparência",
    "help": "Como jogar", "developer": "Modo de desenvolvedor", "show": "Mostrar senha", "hide": "Ocultar senha",
    "rule": "Use de 3 a {max} letras, dígitos, sublinhados ou hífens e uma senha de 8 a 128 caracteres.",
    "online": "Jogar online", "local": "Jogar localmente", "demo": "Assistir a uma partida de bots", "editor": "Editor de mapas",
    "language": "Idioma", "close": "Fechar", "fallback": "A partida será em inglês.",
    "username": "Nome de usuário", "password": "Senha", "signup": "Criar conta", "resume": "Retomar jogo",
    "recovery": "Não usamos e-mail e não é possível recuperar a senha. Guarde-a em um local seguro.",
    "round": "rodada {n}", "back": "Voltar à sala {code}", "reopen": "Reabrir a sala {code}",
    "closeRoom": "Fechar a sala de vez", "unavailable": "A tradução não está disponível para este idioma."
  },
  "fr": {
    "name": "Français", "translate": "Traduire le jeu sur cet appareil",
    "free": "Entièrement gratuit et open source", "players": "Jeu de société en ligne pour 2 à 8 joueurs",
    "guide": "Guide du jeu", "support": "Assistance", "privacy": "Confidentialité",
    "store": "Rejoindre la bêta sur TestFlight", "apk": "Télécharger l’APK pour Android",
    "login": "Se connecter", "account": "Compte", "settings": "Paramètres", "appearance": "Apparence",
    "help": "Comment jouer", "developer": "Mode développeur", "show": "Afficher le mot de passe", "hide": "Masquer le mot de passe",
    "rule": "Utilise de 3 à {max} lettres, chiffres, tirets bas ou traits d’union et un mot de passe de 8 à 128 caractères.",
    "online": "Jouer en ligne", "local": "Jouer en local", "demo": "Regarder une partie de bots", "editor": "Éditeur de cartes",
    "language": "Langue", "close": "Fermer", "fallback": "La partie se joue en anglais.",
    "username": "Nom d’utilisateur", "password": "Mot de passe", "signup": "Créer un compte", "resume": "Reprendre la partie",
    "recovery": "Il n’y a ni adresse e-mail ni récupération du mot de passe. Conserve ton mot de passe en lieu sûr.",
    "round": "manche {n}", "back": "Retour à la salle {code}", "reopen": "Rouvrir la salle {code}",
    "closeRoom": "Fermer définitivement la salle", "unavailable": "La traduction est indisponible pour cette langue."
  },
  "de": {
    "name": "Deutsch", "translate": "Spiel auf diesem Gerät übersetzen",
    "free": "Völlig kostenlos und quelloffen", "players": "Online-Brettspiel für 2–8 Personen",
    "guide": "Spielanleitung", "support": "Support", "privacy": "Datenschutz",
    "store": "Mit TestFlight am Betatest teilnehmen", "apk": "APK für Android herunterladen",
    "login": "Anmelden", "account": "Konto", "settings": "Einstellungen", "appearance": "Erscheinungsbild",
    "help": "So wird gespielt", "developer": "Entwicklermodus", "show": "Passwort anzeigen", "hide": "Passwort verbergen",
    "rule": "Verwende 3–{max} Buchstaben, Ziffern, Unterstriche oder Bindestriche und ein Passwort mit 8–128 Zeichen.",
    "online": "Online spielen", "local": "Lokal spielen", "demo": "Bot-Partie ansehen", "editor": "Karteneditor",
    "language": "Sprache", "close": "Schließen", "fallback": "Die Partie läuft auf Englisch.",
    "username": "Benutzername", "password": "Passwort", "signup": "Konto erstellen", "resume": "Spiel fortsetzen",
    "recovery": "Es gibt keine E-Mail-Adresse zur Anmeldung und keine Passwortwiederherstellung. Bewahre dein Passwort sicher auf.",
    "round": "Runde {n}", "back": "Zurück zu Raum {code}", "reopen": "Raum {code} wieder öffnen",
    "closeRoom": "Raum endgültig schließen", "unavailable": "Für diese Sprache ist keine Übersetzung verfügbar."
  },
  "it": {
    "name": "Italiano", "translate": "Traduci il gioco su questo dispositivo",
    "free": "Completamente gratuito e open source", "players": "Gioco da tavolo online per 2–8 giocatori",
    "guide": "Guida al gioco", "support": "Assistenza", "privacy": "Privacy",
    "store": "Partecipa alla beta su TestFlight", "apk": "Scarica l’APK per Android",
    "login": "Accedi", "account": "Account", "settings": "Impostazioni", "appearance": "Aspetto",
    "help": "Come si gioca", "developer": "Modalità sviluppatore", "show": "Mostra password", "hide": "Nascondi password",
    "rule": "Usa da 3 a {max} lettere, cifre, trattini bassi o trattini e una password da 8 a 128 caratteri.",
    "online": "Gioca online", "local": "Gioca in locale", "demo": "Guarda una partita di bot", "editor": "Editor di mappe",
    "language": "Lingua", "close": "Chiudi", "fallback": "La partita è in inglese.",
    "username": "Nome utente", "password": "Password", "signup": "Crea account", "resume": "Riprendi partita",
    "recovery": "Non usiamo l’e-mail e non puoi recuperare la password. Conservala al sicuro.",
    "round": "turno {n}", "back": "Torna alla stanza {code}", "reopen": "Riapri la stanza {code}",
    "closeRoom": "Chiudi definitivamente la stanza", "unavailable": "Traduzione non disponibile per questa lingua."
  },
  "ar": {
    "name": "العربية", "translate": "ترجمة اللعبة على هذا الجهاز",
    "free": "مجانية بالكامل ومفتوحة المصدر", "players": "لعبة لوحية عبر الإنترنت من لاعبين إلى 8 لاعبين",
    "guide": "دليل اللعبة", "support": "الدعم", "privacy": "الخصوصية",
    "store": "انضم إلى الاختبار التجريبي عبر TestFlight", "apk": "تنزيل ملف APK لنظام Android",
    "login": "تسجيل الدخول", "account": "الحساب", "settings": "الإعدادات", "appearance": "المظهر",
    "help": "طريقة اللعب", "developer": "وضع المطوّر", "show": "إظهار كلمة المرور", "hide": "إخفاء كلمة المرور",
    "rule": "اختر اسمًا من 3 إلى {max} حرفًا باستخدام الأحرف الإنجليزية والأرقام والشرطة والشرطة السفلية، وكلمة مرور من 8 إلى 128 حرفًا.",
    "online": "العب عبر الإنترنت", "local": "العب على هذا الجهاز", "demo": "شاهد مباراة بين الروبوتات", "editor": "محرّر الخرائط",
    "language": "اللغة", "close": "إغلاق", "fallback": "اللعب باللغة الإنجليزية.",
    "username": "اسم المستخدم", "password": "كلمة المرور", "signup": "إنشاء حساب", "resume": "متابعة اللعب",
    "recovery": "لا نطلب بريدًا إلكترونيًا ولا يمكن استعادة كلمة المرور. احتفظ بها في مكان آمن.",
    "round": "الجولة {n}", "back": "العودة إلى الغرفة {code}", "reopen": "إعادة فتح الغرفة {code}",
    "closeRoom": "إغلاق الغرفة نهائيًا", "unavailable": "الترجمة إلى هذه اللغة غير متاحة."
  },
  "bg": {
    "name": "Български", "translate": "Преведи играта на това устройство",
    "free": "Напълно безплатна и с отворен код", "players": "Онлайн настолна игра за 2–8 играчи",
    "guide": "Ръководство за играта", "support": "Поддръжка", "privacy": "Поверителност",
    "store": "Присъединете се към бета теста в TestFlight", "apk": "Изтегли APK за Android",
    "login": "Вход", "account": "Профил", "settings": "Настройки", "appearance": "Външен вид",
    "help": "Как се играе", "developer": "Режим за разработчици", "show": "Покажи паролата", "hide": "Скрий паролата",
    "rule": "Избери име от 3 до {max} латински букви, цифри, долни черти или тирета и парола от 8 до 128 знака.",
    "online": "Играй онлайн", "local": "Играй на това устройство", "demo": "Гледай игра между ботове", "editor": "Редактор на карти",
    "language": "Език", "close": "Затвори", "fallback": "Играта е на английски.",
    "username": "Потребителско име", "password": "Парола", "signup": "Създай профил", "resume": "Продължи играта",
    "recovery": "Не използваме имейл и паролата не може да се възстанови. Пази я на сигурно място.",
    "round": "рунд {n}", "back": "Обратно в стая {code}", "reopen": "Отвори отново стая {code}",
    "closeRoom": "Затвори стаята окончателно", "unavailable": "Преводът на този език не е наличен."
  },
  "bn": {
    "name": "বাংলা", "translate": "এই ডিভাইসে গেমটি অনুবাদ করুন",
    "free": "সম্পূর্ণ বিনামূল্যে ও ওপেন সোর্স", "players": "২ থেকে ৮ জনের জন্য অনলাইন বোর্ড গেম",
    "guide": "গেমের নির্দেশিকা", "support": "সহায়তা", "privacy": "গোপনীয়তা",
    "store": "TestFlight-এ বিটা পরীক্ষায় যোগ দিন", "apk": "Android-এর জন্য APK ডাউনলোড করুন",
    "login": "লগ ইন", "account": "অ্যাকাউন্ট", "settings": "সেটিংস", "appearance": "সাজসজ্জা",
    "help": "যেভাবে খেলবেন", "developer": "ডেভেলপার মোড", "show": "পাসওয়ার্ড দেখান", "hide": "পাসওয়ার্ড লুকান",
    "rule": "ইংরেজি অক্ষর, সংখ্যা, আন্ডারস্কোর বা হাইফেন দিয়ে 3 থেকে {max} অক্ষরের নাম বেছে নিন। পাসওয়ার্ড 8 থেকে 128 অক্ষরের হতে হবে।",
    "online": "অনলাইনে খেলুন", "local": "এই ডিভাইসে খেলুন", "demo": "বটদের খেলা দেখুন", "editor": "মানচিত্র সম্পাদক",
    "language": "ভাষা", "close": "বন্ধ করুন", "fallback": "খেলাটি ইংরেজিতে চলবে।",
    "username": "ব্যবহারকারীর নাম", "password": "পাসওয়ার্ড", "signup": "অ্যাকাউন্ট তৈরি করুন", "resume": "খেলা চালিয়ে যান",
    "recovery": "ইমেল লাগে না এবং পাসওয়ার্ড পুনরুদ্ধার করা যায় না। পাসওয়ার্ড নিরাপদে রাখুন।",
    "round": "রাউন্ড {n}", "back": "{code} রুমে ফিরুন", "reopen": "{code} রুম আবার খুলুন",
    "closeRoom": "রুম স্থায়ীভাবে বন্ধ করুন", "unavailable": "এই ভাষায় অনুবাদ পাওয়া যাচ্ছে না।"
  },
  "cs": {
    "name": "Čeština", "translate": "Přeložit hru na tomto zařízení",
    "free": "Zcela zdarma a s otevřeným zdrojovým kódem", "players": "Online desková hra pro 2 až 8 hráčů",
    "guide": "Průvodce hrou", "support": "Podpora", "privacy": "Soukromí",
    "store": "Zapojit se do testování betaverze v TestFlight", "apk": "Stáhnout APK pro Android",
    "login": "Přihlásit se", "account": "Účet", "settings": "Nastavení", "appearance": "Vzhled",
    "help": "Jak hrát", "developer": "Režim pro vývojáře", "show": "Zobrazit heslo", "hide": "Skrýt heslo",
    "rule": "Jméno může mít 3 až {max} znaků (písmena bez diakritiky, číslice, podtržítka nebo spojovníky) a heslo 8 až 128 znaků.",
    "online": "Hrát online", "local": "Hrát na tomto zařízení", "demo": "Sledovat hru botů", "editor": "Editor map",
    "language": "Jazyk", "close": "Zavřít", "fallback": "Hra je v angličtině.",
    "username": "Uživatelské jméno", "password": "Heslo", "signup": "Vytvořit účet", "resume": "Pokračovat ve hře",
    "recovery": "E-mail není potřeba a heslo nelze obnovit. Ulož si ho na bezpečném místě.",
    "round": "{n}. kolo", "back": "Zpět do místnosti {code}", "reopen": "Znovu otevřít místnost {code}",
    "closeRoom": "Trvale zavřít místnost", "unavailable": "Překlad do tohoto jazyka není k dispozici."
  },
  "da": {
    "name": "Dansk", "translate": "Oversæt spillet på denne enhed",
    "free": "Helt gratis og med åben kildekode", "players": "Onlinebrætspil for 2–8 spillere",
    "guide": "Spilguide", "support": "Hjælp", "privacy": "Privatliv",
    "store": "Deltag i betatesten via TestFlight", "apk": "Hent APK til Android",
    "login": "Log ind", "account": "Konto", "settings": "Indstillinger", "appearance": "Udseende",
    "help": "Sådan spiller du", "developer": "Udviklertilstand", "show": "Vis adgangskode", "hide": "Skjul adgangskode",
    "rule": "Vælg et navn på 3–{max} tegn (A–Z, a–z, tal, understregninger eller bindestreger) og en adgangskode på 8–128 tegn.",
    "online": "Spil online", "local": "Spil lokalt", "demo": "Se robotterne spille", "editor": "Korteditor",
    "language": "Sprog", "close": "Luk", "fallback": "Spillet er på engelsk.",
    "username": "Brugernavn", "password": "Adgangskode", "signup": "Opret konto", "resume": "Fortsæt spillet",
    "recovery": "Vi bruger ikke e-mail, og du kan ikke gendanne din adgangskode. Gem den et sikkert sted.",
    "round": "runde {n}", "back": "Tilbage til rum {code}", "reopen": "Genåbn rum {code}",
    "closeRoom": "Luk rummet permanent", "unavailable": "Oversættelse til dette sprog er ikke tilgængelig."
  },
  "el": {
    "name": "Ελληνικά", "translate": "Μετάφραση παιχνιδιού σε αυτή τη συσκευή",
    "free": "Εντελώς δωρεάν και ανοιχτού κώδικα", "players": "Διαδικτυακό επιτραπέζιο για 2–8 παίκτες",
    "guide": "Οδηγός παιχνιδιού", "support": "Υποστήριξη", "privacy": "Απόρρητο",
    "store": "Συμμετοχή στη δοκιμή beta μέσω TestFlight", "apk": "Λήψη APK για Android",
    "login": "Σύνδεση", "account": "Λογαριασμός", "settings": "Ρυθμίσεις", "appearance": "Εμφάνιση",
    "help": "Πώς παίζεται", "developer": "Λειτουργία προγραμματιστή", "show": "Εμφάνιση κωδικού", "hide": "Απόκρυψη κωδικού",
    "rule": "Διάλεξε όνομα με 3–{max} λατινικά γράμματα, ψηφία, κάτω παύλες ή παύλες και κωδικό με 8–128 χαρακτήρες.",
    "online": "Παίξε online", "local": "Παίξε στη συσκευή", "demo": "Δες μια παρτίδα με bots", "editor": "Επεξεργασία χαρτών",
    "language": "Γλώσσα", "close": "Κλείσιμο", "fallback": "Το παιχνίδι είναι στα αγγλικά.",
    "username": "Όνομα χρήστη", "password": "Κωδικός πρόσβασης", "signup": "Δημιουργία λογαριασμού", "resume": "Συνέχεια παιχνιδιού",
    "recovery": "Δεν ζητάμε email και δεν υπάρχει ανάκτηση κωδικού. Φύλαξέ τον σε ασφαλές μέρος.",
    "round": "γύρος {n}", "back": "Επιστροφή στο δωμάτιο {code}", "reopen": "Άνοιξε ξανά το δωμάτιο {code}",
    "closeRoom": "Οριστικό κλείσιμο δωματίου", "unavailable": "Δεν υπάρχει διαθέσιμη μετάφραση για αυτή τη γλώσσα."
  },
  "fi": {
    "name": "Suomi", "translate": "Käännä peli tällä laitteella",
    "free": "Täysin ilmainen ja avointa lähdekoodia", "players": "Lautapeli verkossa 2–8 pelaajalle",
    "guide": "Peliopas", "support": "Tuki", "privacy": "Tietosuoja",
    "store": "Liity beetatestiin TestFlightissa", "apk": "Lataa Androidin APK-tiedosto",
    "login": "Kirjaudu sisään", "account": "Tili", "settings": "Asetukset", "appearance": "Ulkoasu",
    "help": "Näin pelaat", "developer": "Kehittäjätila", "show": "Näytä salasana", "hide": "Piilota salasana",
    "rule": "Valitse 3–{max} merkin käyttäjänimi (A–Z, a–z, numerot, ala- ja yhdysviivat) ja 8–128 merkin salasana.",
    "online": "Pelaa verkossa", "local": "Pelaa tällä laitteella", "demo": "Katso bottien peliä", "editor": "Karttaeditori",
    "language": "Kieli", "close": "Sulje", "fallback": "Peli on englanniksi.",
    "username": "Käyttäjänimi", "password": "Salasana", "signup": "Luo tili", "resume": "Jatka peliä",
    "recovery": "Sähköpostia ei tarvita eikä salasanaa voi palauttaa. Säilytä se turvallisessa paikassa.",
    "round": "kierros {n}", "back": "Takaisin huoneeseen {code}", "reopen": "Avaa huone {code} uudelleen",
    "closeRoom": "Sulje huone pysyvästi", "unavailable": "Käännöstä tälle kielelle ei ole saatavilla."
  },
  "he": {
    "name": "עברית", "translate": "תרגום המשחק במכשיר הזה",
    "free": "חינמי לגמרי ובקוד פתוח", "players": "משחק לוח מקוון ל־2 עד 8 שחקנים",
    "guide": "מדריך למשחק", "support": "תמיכה", "privacy": "פרטיות",
    "store": "הצטרפות לבדיקת הבטא דרך TestFlight", "apk": "הורדת קובץ APK ל־Android",
    "login": "כניסה", "account": "חשבון", "settings": "הגדרות", "appearance": "מראה",
    "help": "איך משחקים", "developer": "מצב מפתחים", "show": "הצגת הסיסמה", "hide": "הסתרת הסיסמה",
    "rule": "יש לבחור שם באורך 3 עד {max} תווים (אותיות באנגלית, ספרות, קו תחתון או מקף) וסיסמה באורך 8 עד 128 תווים.",
    "online": "משחק מקוון", "local": "משחק במכשיר הזה", "demo": "צפייה במשחק בין בוטים", "editor": "עורך מפות",
    "language": "שפה", "close": "סגירה", "fallback": "המשחק באנגלית.",
    "username": "שם משתמש", "password": "סיסמה", "signup": "יצירת חשבון", "resume": "המשך המשחק",
    "recovery": "אין צורך בדוא״ל ואי אפשר לשחזר את הסיסמה. חשוב לשמור אותה במקום בטוח.",
    "round": "סיבוב {n}", "back": "חזרה לחדר {code}", "reopen": "פתיחה מחדש של חדר {code}",
    "closeRoom": "סגירת החדר לצמיתות", "unavailable": "אין תרגום זמין לשפה הזאת."
  },
  "hi": {
    "name": "हिन्दी", "translate": "इस डिवाइस पर गेम का अनुवाद करें",
    "free": "पूरी तरह मुफ़्त और ओपन सोर्स", "players": "2 से 8 खिलाड़ियों के लिए ऑनलाइन बोर्ड गेम",
    "guide": "गेम गाइड", "support": "सहायता", "privacy": "निजता",
    "store": "TestFlight पर बीटा टेस्ट में शामिल हों", "apk": "Android के लिए APK डाउनलोड करें",
    "login": "लॉग इन करें", "account": "खाता", "settings": "सेटिंग्स", "appearance": "दिखावट",
    "help": "कैसे खेलें", "developer": "डेवलपर मोड", "show": "पासवर्ड दिखाएँ", "hide": "पासवर्ड छिपाएँ",
    "rule": "अंग्रेज़ी अक्षरों, अंकों, अंडरस्कोर या हाइफ़न से 3 से {max} वर्णों का नाम चुनें। पासवर्ड 8 से 128 वर्णों का होना चाहिए।",
    "online": "ऑनलाइन खेलें", "local": "इस डिवाइस पर खेलें", "demo": "बॉट्स का खेल देखें", "editor": "मैप एडिटर",
    "language": "भाषा", "close": "बंद करें", "fallback": "गेम अंग्रेज़ी में है।",
    "username": "उपयोगकर्ता नाम", "password": "पासवर्ड", "signup": "खाता बनाएँ", "resume": "खेल जारी रखें",
    "recovery": "ईमेल की ज़रूरत नहीं है और पासवर्ड वापस नहीं मिल सकता। इसे सुरक्षित रखें।",
    "round": "राउंड {n}", "back": "रूम {code} में लौटें", "reopen": "रूम {code} फिर खोलें",
    "closeRoom": "रूम हमेशा के लिए बंद करें", "unavailable": "इस भाषा में अनुवाद उपलब्ध नहीं है।"
  },
  "hr": {
    "name": "Hrvatski", "translate": "Prevedi igru na ovom uređaju",
    "free": "Potpuno besplatna i otvorenog koda", "players": "Društvena igra na mreži za 2 do 8 igrača",
    "guide": "Vodič kroz igru", "support": "Podrška", "privacy": "Privatnost",
    "store": "Pridružite se beta testiranju putem aplikacije TestFlight", "apk": "Preuzmi APK za Android",
    "login": "Prijava", "account": "Račun", "settings": "Postavke", "appearance": "Izgled",
    "help": "Kako igrati", "developer": "Način rada za razvojne programere", "show": "Prikaži lozinku", "hide": "Sakrij lozinku",
    "rule": "Odaberi ime od 3 do {max} znakova (slova bez kvačica, znamenke, podvlake ili spojnice) i lozinku od 8 do 128 znakova.",
    "online": "Igraj na mreži", "local": "Igraj na ovom uređaju", "demo": "Gledaj partiju botova", "editor": "Uređivač karata",
    "language": "Jezik", "close": "Zatvori", "fallback": "Igra je na engleskom.",
    "username": "Korisničko ime", "password": "Lozinka", "signup": "Izradi račun", "resume": "Nastavi igru",
    "recovery": "Ne tražimo e-poštu i lozinku nije moguće vratiti. Čuvaj je na sigurnom.",
    "round": "krug {n}", "back": "Natrag u sobu {code}", "reopen": "Ponovno otvori sobu {code}",
    "closeRoom": "Trajno zatvori sobu", "unavailable": "Prijevod na ovaj jezik nije dostupan."
  },
  "hu": {
    "name": "Magyar", "translate": "A játék lefordítása ezen az eszközön",
    "free": "Teljesen ingyenes és nyílt forráskódú", "players": "Online társasjáték 2–8 játékosnak",
    "guide": "Játékkalauz", "support": "Segítség", "privacy": "Adatvédelem",
    "store": "Csatlakozás a bétateszthez a TestFlight alkalmazásban", "apk": "Android APK letöltése",
    "login": "Belépés", "account": "Fiók", "settings": "Beállítások", "appearance": "Megjelenés",
    "help": "Játékszabályok", "developer": "Fejlesztői mód", "show": "Jelszó megjelenítése", "hide": "Jelszó elrejtése",
    "rule": "A név 3–{max} karakter lehet (ékezet nélküli betűk, számjegyek, aláhúzás vagy kötőjel). A jelszó 8–128 karakterből álljon.",
    "online": "Játék online", "local": "Helyi játék", "demo": "Botok játékának megtekintése", "editor": "Térképszerkesztő",
    "language": "Nyelv", "close": "Bezárás", "fallback": "A játék angol nyelvű.",
    "username": "Felhasználónév", "password": "Jelszó", "signup": "Fiók létrehozása", "resume": "Játék folytatása",
    "recovery": "Nem kérünk e-mail-címet, és a jelszavadat nem lehet visszaállítani. Őrizd biztonságos helyen.",
    "round": "{n}. forduló", "back": "Vissza a szobába ({code})", "reopen": "Szoba újbóli megnyitása ({code})",
    "closeRoom": "Szoba végleges bezárása", "unavailable": "Ehhez a nyelvhez nincs elérhető fordítás."
  },
  "id": {
    "name": "Bahasa Indonesia", "translate": "Terjemahkan permainan di perangkat ini",
    "free": "Sepenuhnya gratis dan bersumber terbuka", "players": "Permainan papan daring untuk 2–8 pemain",
    "guide": "Panduan permainan", "support": "Bantuan", "privacy": "Privasi",
    "store": "Ikuti uji beta di TestFlight", "apk": "Unduh APK Android",
    "login": "Masuk", "account": "Akun", "settings": "Pengaturan", "appearance": "Tampilan",
    "help": "Cara bermain", "developer": "Mode pengembang", "show": "Tampilkan kata sandi", "hide": "Sembunyikan kata sandi",
    "rule": "Pilih nama sepanjang 3–{max} karakter (huruf, angka, garis bawah, atau tanda hubung) dan kata sandi sepanjang 8–128 karakter.",
    "online": "Main daring", "local": "Main di perangkat ini", "demo": "Tonton permainan bot", "editor": "Editor peta",
    "language": "Bahasa", "close": "Tutup", "fallback": "Permainan menggunakan bahasa Inggris.",
    "username": "Nama pengguna", "password": "Kata sandi", "signup": "Buat akun", "resume": "Lanjutkan permainan",
    "recovery": "Email tidak diperlukan dan kata sandi tidak dapat dipulihkan. Simpan kata sandi dengan aman.",
    "round": "ronde {n}", "back": "Kembali ke ruang {code}", "reopen": "Buka kembali ruang {code}",
    "closeRoom": "Tutup ruang secara permanen", "unavailable": "Terjemahan untuk bahasa ini tidak tersedia."
  },
  "ja": {
    "name": "日本語", "translate": "この端末でゲームを翻訳",
    "free": "完全無料のオープンソースゲーム", "players": "2〜8人で遊べるオンラインボードゲーム",
    "guide": "ゲームガイド", "support": "サポート", "privacy": "プライバシー",
    "store": "TestFlightでベータテストに参加", "apk": "Android用APKをダウンロード",
    "login": "ログイン", "account": "アカウント", "settings": "設定", "appearance": "外観",
    "help": "遊び方", "developer": "開発者モード", "show": "パスワードを表示", "hide": "パスワードを隠す",
    "rule": "ユーザー名は半角英数字、アンダースコア、ハイフンを使って3〜{max}文字で、パスワードは8〜128文字で入力してください。",
    "online": "オンラインで遊ぶ", "local": "この端末で遊ぶ", "demo": "ボット同士の対戦を見る", "editor": "マップエディター",
    "language": "言語", "close": "閉じる", "fallback": "ゲーム中は英語で表示されます。",
    "username": "ユーザー名", "password": "パスワード", "signup": "アカウントを作成", "resume": "ゲームを再開",
    "recovery": "メールアドレスの登録は不要です。パスワードは再設定できないため、大切に保管してください。",
    "round": "ラウンド{n}", "back": "ルーム{code}に戻る", "reopen": "ルーム{code}を再開",
    "closeRoom": "ルームを完全に閉じる", "unavailable": "この言語への翻訳は利用できません。"
  },
  "kn": {
    "name": "ಕನ್ನಡ", "translate": "ಈ ಸಾಧನದಲ್ಲಿ ಆಟವನ್ನು ಅನುವಾದಿಸಿ",
    "free": "ಸಂಪೂರ್ಣ ಉಚಿತ ಮತ್ತು ಮುಕ್ತ ತಂತ್ರಾಂಶ", "players": "2 ರಿಂದ 8 ಜನರಿಗೆ ಆನ್‌ಲೈನ್ ಬೋರ್ಡ್ ಆಟ",
    "guide": "ಆಟದ ಕೈಪಿಡಿ", "support": "ಸಹಾಯ", "privacy": "ಗೌಪ್ಯತೆ",
    "store": "TestFlight ಮೂಲಕ ಬೀಟಾ ಪರೀಕ್ಷೆಗೆ ಸೇರಿ", "apk": "Android ಗಾಗಿ APK ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ",
    "login": "ಲಾಗಿನ್", "account": "ಖಾತೆ", "settings": "ಸೆಟ್ಟಿಂಗ್‌ಗಳು", "appearance": "ನೋಟ",
    "help": "ಆಡುವ ವಿಧಾನ", "developer": "ಡೆವಲಪರ್ ಮೋಡ್", "show": "ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ", "hide": "ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ",
    "rule": "ಇಂಗ್ಲಿಷ್ ಅಕ್ಷರಗಳು, ಅಂಕಿಗಳು, ಅಂಡರ್‌ಸ್ಕೋರ್ ಅಥವಾ ಹೈಫನ್ ಬಳಸಿ 3 ರಿಂದ {max} ಅಕ್ಷರಗಳ ಹೆಸರು ಆರಿಸಿ. ಪಾಸ್‌ವರ್ಡ್ 8 ರಿಂದ 128 ಅಕ್ಷರಗಳಿರಲಿ.",
    "online": "ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಆಡಿ", "local": "ಈ ಸಾಧನದಲ್ಲಿ ಆಡಿ", "demo": "ಬಾಟ್‌ಗಳ ಆಟ ವೀಕ್ಷಿಸಿ", "editor": "ನಕ್ಷೆ ಸಂಪಾದಕ",
    "language": "ಭಾಷೆ", "close": "ಮುಚ್ಚಿ", "fallback": "ಆಟ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿದೆ.",
    "username": "ಬಳಕೆದಾರರ ಹೆಸರು", "password": "ಪಾಸ್‌ವರ್ಡ್", "signup": "ಖಾತೆ ರಚಿಸಿ", "resume": "ಆಟ ಮುಂದುವರಿಸಿ",
    "recovery": "ಇಮೇಲ್ ಅಗತ್ಯವಿಲ್ಲ. ಪಾಸ್‌ವರ್ಡ್ ಮರಳಿ ಪಡೆಯಲು ಸಾಧ್ಯವಿಲ್ಲ. ಅದನ್ನು ಸುರಕ್ಷಿತವಾಗಿಡಿ.",
    "round": "ಸುತ್ತು {n}", "back": "{code} ಕೋಣೆಗೆ ಹಿಂತಿರುಗಿ", "reopen": "{code} ಕೋಣೆಯನ್ನು ಮತ್ತೆ ತೆರೆಯಿರಿ",
    "closeRoom": "ಕೋಣೆಯನ್ನು ಶಾಶ್ವತವಾಗಿ ಮುಚ್ಚಿ", "unavailable": "ಈ ಭಾಷೆಗೆ ಅನುವಾದ ಲಭ್ಯವಿಲ್ಲ."
  },
  "ko": {
    "name": "한국어", "translate": "이 기기에서 게임 번역",
    "free": "완전 무료 오픈 소스 게임", "players": "2~8명이 함께하는 온라인 보드게임",
    "guide": "게임 가이드", "support": "고객 지원", "privacy": "개인정보 보호",
    "store": "TestFlight에서 베타 테스트 참여하기", "apk": "Android용 APK 다운로드",
    "login": "로그인", "account": "계정", "settings": "설정", "appearance": "화면 테마",
    "help": "게임 방법", "developer": "개발자 모드", "show": "비밀번호 표시", "hide": "비밀번호 숨기기",
    "rule": "사용자 이름은 영문자, 숫자, 밑줄 또는 하이픈을 사용해 3~{max}자로, 비밀번호는 8~128자로 입력하세요.",
    "online": "온라인 플레이", "local": "이 기기에서 플레이", "demo": "봇 대전 관전", "editor": "지도 편집기",
    "language": "언어", "close": "닫기", "fallback": "게임은 영어로 진행됩니다.",
    "username": "사용자 이름", "password": "비밀번호", "signup": "계정 만들기", "resume": "게임 이어하기",
    "recovery": "이메일이 필요 없으며 비밀번호를 복구할 수 없습니다. 비밀번호를 안전하게 보관하세요.",
    "round": "{n}라운드", "back": "{code} 방으로 돌아가기", "reopen": "{code} 방 다시 열기",
    "closeRoom": "방 영구 닫기", "unavailable": "이 언어로 번역할 수 없습니다."
  },
  "lt": {
    "name": "Lietuvių", "translate": "Išversti žaidimą šiame įrenginyje",
    "free": "Visiškai nemokamas ir atvirojo kodo", "players": "Stalo žaidimas internetu 2–8 žaidėjams",
    "guide": "Žaidimo vadovas", "support": "Pagalba", "privacy": "Privatumas",
    "store": "Prisijungti prie beta versijos testavimo per „TestFlight“", "apk": "Atsisiųsti „Android“ APK",
    "login": "Prisijungti", "account": "Paskyra", "settings": "Nustatymai", "appearance": "Išvaizda",
    "help": "Kaip žaisti", "developer": "Kūrėjo režimas", "show": "Rodyti slaptažodį", "hide": "Slėpti slaptažodį",
    "rule": "Pasirink 3–{max} ženklų vardą (A–Z, a–z, skaitmenys, apatiniai brūkšniai arba brūkšneliai) ir 8–128 ženklų slaptažodį.",
    "online": "Žaisti internetu", "local": "Žaisti šiame įrenginyje", "demo": "Stebėti botų žaidimą", "editor": "Žemėlapių rengyklė",
    "language": "Kalba", "close": "Uždaryti", "fallback": "Žaidimas vyksta anglų kalba.",
    "username": "Naudotojo vardas", "password": "Slaptažodis", "signup": "Sukurti paskyrą", "resume": "Tęsti žaidimą",
    "recovery": "El. pašto nereikia, o slaptažodžio atkurti negalima. Saugok jį patikimoje vietoje.",
    "round": "{n} ratas", "back": "Grįžti į kambarį {code}", "reopen": "Vėl atidaryti kambarį {code}",
    "closeRoom": "Uždaryti kambarį visam laikui", "unavailable": "Vertimas į šią kalbą negalimas."
  },
  "mr": {
    "name": "मराठी", "translate": "या डिव्हाइसवर खेळाचे भाषांतर करा",
    "free": "पूर्णपणे मोफत आणि मुक्त स्रोत", "players": "2 ते 8 खेळाडूंसाठी ऑनलाइन बोर्ड गेम",
    "guide": "खेळाचे मार्गदर्शक", "support": "मदत", "privacy": "गोपनीयता",
    "store": "TestFlight वर बीटा चाचणीत सहभागी व्हा", "apk": "Android साठी APK डाउनलोड करा",
    "login": "लॉग इन करा", "account": "खाते", "settings": "सेटिंग्ज", "appearance": "स्वरूप",
    "help": "कसे खेळायचे", "developer": "डेव्हलपर मोड", "show": "पासवर्ड दाखवा", "hide": "पासवर्ड लपवा",
    "rule": "इंग्रजी अक्षरे, अंक, अंडरस्कोअर किंवा हायफन वापरून 3 ते {max} वर्णांचे नाव निवडा. पासवर्ड 8 ते 128 वर्णांचा असावा.",
    "online": "ऑनलाइन खेळा", "local": "या डिव्हाइसवर खेळा", "demo": "बॉट्सचा खेळ पाहा", "editor": "नकाशा संपादक",
    "language": "भाषा", "close": "बंद करा", "fallback": "खेळ इंग्रजीत आहे.",
    "username": "वापरकर्तानाव", "password": "पासवर्ड", "signup": "खाते तयार करा", "resume": "खेळ सुरू ठेवा",
    "recovery": "ईमेलची आवश्यकता नाही आणि पासवर्ड पुन्हा मिळवता येत नाही. तो सुरक्षित ठेवा.",
    "round": "फेरी {n}", "back": "{code} खोलीत परत जा", "reopen": "{code} खोली पुन्हा उघडा",
    "closeRoom": "खोली कायमची बंद करा", "unavailable": "या भाषेत भाषांतर उपलब्ध नाही."
  },
  "nl": {
    "name": "Nederlands", "translate": "Spel op dit apparaat vertalen",
    "free": "Helemaal gratis en open source", "players": "Online bordspel voor 2 tot 8 spelers",
    "guide": "Spelgids", "support": "Hulp", "privacy": "Privacy",
    "store": "Doe mee aan de bètatest via TestFlight", "apk": "Download de APK voor Android",
    "login": "Inloggen", "account": "Account", "settings": "Instellingen", "appearance": "Weergave",
    "help": "Zo speel je", "developer": "Ontwikkelaarsmodus", "show": "Wachtwoord tonen", "hide": "Wachtwoord verbergen",
    "rule": "Kies een naam van 3–{max} tekens (letters, cijfers, liggende streepjes of koppeltekens) en een wachtwoord van 8–128 tekens.",
    "online": "Online spelen", "local": "Lokaal spelen", "demo": "Kijk hoe bots spelen", "editor": "Kaarteditor",
    "language": "Taal", "close": "Sluiten", "fallback": "Het spel is in het Engels.",
    "username": "Gebruikersnaam", "password": "Wachtwoord", "signup": "Account aanmaken", "resume": "Spel hervatten",
    "recovery": "We vragen geen e-mailadres en je kunt je wachtwoord niet herstellen. Bewaar het goed.",
    "round": "ronde {n}", "back": "Terug naar kamer {code}", "reopen": "Kamer {code} heropenen",
    "closeRoom": "Kamer definitief sluiten", "unavailable": "Vertaling naar deze taal is niet beschikbaar."
  },
  "no": {
    "name": "Norsk", "translate": "Oversett spillet på denne enheten",
    "free": "Helt gratis og med åpen kildekode", "players": "Brettspill på nett for 2–8 spillere",
    "guide": "Spillguide", "support": "Hjelp", "privacy": "Personvern",
    "store": "Bli med på betatesten i TestFlight", "apk": "Last ned APK for Android",
    "login": "Logg inn", "account": "Konto", "settings": "Innstillinger", "appearance": "Utseende",
    "help": "Slik spiller du", "developer": "Utviklermodus", "show": "Vis passord", "hide": "Skjul passord",
    "rule": "Velg et navn på 3–{max} tegn (A–Z, a–z, tall, understreker eller bindestreker) og et passord på 8–128 tegn.",
    "online": "Spill på nett", "local": "Spill lokalt", "demo": "Se robotene spille", "editor": "Kartredigering",
    "language": "Språk", "close": "Lukk", "fallback": "Spillet er på engelsk.",
    "username": "Brukernavn", "password": "Passord", "signup": "Opprett konto", "resume": "Fortsett spillet",
    "recovery": "Vi ber ikke om e-post, og du kan ikke gjenopprette passordet. Oppbevar det trygt.",
    "round": "runde {n}", "back": "Tilbake til rom {code}", "reopen": "Åpne rom {code} igjen",
    "closeRoom": "Lukk rommet for godt", "unavailable": "Oversettelse til dette språket er ikke tilgjengelig."
  },
  "pl": {
    "name": "Polski", "translate": "Przetłumacz grę na tym urządzeniu",
    "free": "Całkowicie darmowa i z otwartym kodem", "players": "Gra planszowa online dla 2–8 osób",
    "guide": "Przewodnik po grze", "support": "Pomoc", "privacy": "Prywatność",
    "store": "Dołącz do testów beta w TestFlight", "apk": "Pobierz APK na Androida",
    "login": "Zaloguj się", "account": "Konto", "settings": "Ustawienia", "appearance": "Wygląd",
    "help": "Jak grać", "developer": "Tryb programisty", "show": "Pokaż hasło", "hide": "Ukryj hasło",
    "rule": "Wybierz nazwę o długości 3–{max} znaków (litery bez polskich znaków, cyfry, podkreślenia lub łączniki) i hasło o długości 8–128 znaków.",
    "online": "Graj online", "local": "Graj lokalnie", "demo": "Oglądaj grę botów", "editor": "Edytor map",
    "language": "Język", "close": "Zamknij", "fallback": "Gra jest po angielsku.",
    "username": "Nazwa użytkownika", "password": "Hasło", "signup": "Utwórz konto", "resume": "Wznów grę",
    "recovery": "Nie wymagamy adresu e-mail i nie można odzyskać hasła. Zachowaj je w bezpiecznym miejscu.",
    "round": "runda {n}", "back": "Wróć do pokoju {code}", "reopen": "Otwórz ponownie pokój {code}",
    "closeRoom": "Zamknij pokój na stałe", "unavailable": "Tłumaczenie na ten język jest niedostępne."
  },
  "ro": {
    "name": "Română", "translate": "Tradu jocul pe acest dispozitiv",
    "free": "Complet gratuit și cu sursă deschisă", "players": "Joc de societate online pentru 2–8 jucători",
    "guide": "Ghidul jocului", "support": "Asistență", "privacy": "Confidențialitate",
    "store": "Participă la testarea beta prin TestFlight", "apk": "Descarcă fișierul APK pentru Android",
    "login": "Conectare", "account": "Cont", "settings": "Setări", "appearance": "Aspect",
    "help": "Cum se joacă", "developer": "Mod dezvoltator", "show": "Arată parola", "hide": "Ascunde parola",
    "rule": "Alege un nume de 3–{max} caractere (litere fără diacritice, cifre, liniuțe de subliniere sau cratime) și o parolă de 8–128 de caractere.",
    "online": "Joacă online", "local": "Joacă pe acest dispozitiv", "demo": "Urmărește o partidă între boți", "editor": "Editor de hărți",
    "language": "Limbă", "close": "Închide", "fallback": "Jocul este în engleză.",
    "username": "Nume de utilizator", "password": "Parolă", "signup": "Creează un cont", "resume": "Continuă jocul",
    "recovery": "Nu cerem o adresă de e-mail și parola nu poate fi recuperată. Păstreaz-o în siguranță.",
    "round": "runda {n}", "back": "Înapoi în camera {code}", "reopen": "Redeschide camera {code}",
    "closeRoom": "Închide camera definitiv", "unavailable": "Traducerea în această limbă nu este disponibilă."
  },
  "ru": {
    "name": "Русский", "translate": "Перевести игру на этом устройстве",
    "free": "Полностью бесплатная игра с открытым кодом", "players": "Настольная игра онлайн для 2–8 игроков",
    "guide": "Руководство по игре", "support": "Поддержка", "privacy": "Конфиденциальность",
    "store": "Присоединиться к бета-тестированию в TestFlight", "apk": "Скачать APK для Android",
    "login": "Войти", "account": "Аккаунт", "settings": "Настройки", "appearance": "Оформление",
    "help": "Как играть", "developer": "Режим разработчика", "show": "Показать пароль", "hide": "Скрыть пароль",
    "rule": "Выберите имя длиной от 3 до {max} знаков (латинские буквы, цифры, подчёркивания или дефисы) и пароль длиной от 8 до 128 знаков.",
    "online": "Играть онлайн", "local": "Играть на этом устройстве", "demo": "Смотреть игру ботов", "editor": "Редактор карт",
    "language": "Язык", "close": "Закрыть", "fallback": "Игра идёт на английском языке.",
    "username": "Имя пользователя", "password": "Пароль", "signup": "Создать аккаунт", "resume": "Продолжить игру",
    "recovery": "Электронная почта не нужна. Восстановить пароль нельзя, поэтому сохраните его в надёжном месте.",
    "round": "раунд {n}", "back": "Вернуться в комнату {code}", "reopen": "Снова открыть комнату {code}",
    "closeRoom": "Закрыть комнату навсегда", "unavailable": "Перевод на этот язык недоступен."
  },
  "sk": {
    "name": "Slovenčina", "translate": "Preložiť hru na tomto zariadení",
    "free": "Úplne zadarmo a s otvoreným zdrojovým kódom", "players": "Online stolová hra pre 2 až 8 hráčov",
    "guide": "Sprievodca hrou", "support": "Podpora", "privacy": "Súkromie",
    "store": "Zapojiť sa do beta testovania cez TestFlight", "apk": "Stiahnuť APK pre Android",
    "login": "Prihlásiť sa", "account": "Účet", "settings": "Nastavenia", "appearance": "Vzhľad",
    "help": "Ako hrať", "developer": "Vývojársky režim", "show": "Zobraziť heslo", "hide": "Skryť heslo",
    "rule": "Meno môže mať 3 až {max} znakov (písmená bez diakritiky, číslice, podčiarkovníky alebo spojovníky) a heslo 8 až 128 znakov.",
    "online": "Hrať online", "local": "Hrať na tomto zariadení", "demo": "Sledovať hru botov", "editor": "Editor máp",
    "language": "Jazyk", "close": "Zavrieť", "fallback": "Hra je v angličtine.",
    "username": "Používateľské meno", "password": "Heslo", "signup": "Vytvoriť účet", "resume": "Pokračovať v hre",
    "recovery": "E-mail netreba a heslo sa nedá obnoviť. Uchovaj si ho na bezpečnom mieste.",
    "round": "{n}. kolo", "back": "Späť do miestnosti {code}", "reopen": "Znova otvoriť miestnosť {code}",
    "closeRoom": "Natrvalo zavrieť miestnosť", "unavailable": "Preklad do tohto jazyka nie je k dispozícii."
  },
  "sl": {
    "name": "Slovenščina", "translate": "Prevedi igro v tej napravi",
    "free": "Povsem brezplačna in odprtokodna", "players": "Spletna namizna igra za 2–8 igralcev",
    "guide": "Vodnik po igri", "support": "Pomoč", "privacy": "Zasebnost",
    "store": "Pridružite se preizkusu beta prek aplikacije TestFlight", "apk": "Prenesi APK za Android",
    "login": "Prijava", "account": "Račun", "settings": "Nastavitve", "appearance": "Videz",
    "help": "Kako igrati", "developer": "Razvijalski način", "show": "Pokaži geslo", "hide": "Skrij geslo",
    "rule": "Izberi ime s 3 do {max} znaki (črke brez strešic, številke, podčrtaji ali vezaji) in geslo z 8 do 128 znaki.",
    "online": "Igraj na spletu", "local": "Igraj na tej napravi", "demo": "Glej igro botov", "editor": "Urejevalnik zemljevidov",
    "language": "Jezik", "close": "Zapri", "fallback": "Igra je v angleščini.",
    "username": "Uporabniško ime", "password": "Geslo", "signup": "Ustvari račun", "resume": "Nadaljuj igro",
    "recovery": "E-pošta ni potrebna in gesla ni mogoče obnoviti. Shrani ga na varno.",
    "round": "{n}. krog", "back": "Nazaj v sobo {code}", "reopen": "Znova odpri sobo {code}",
    "closeRoom": "Trajno zapri sobo", "unavailable": "Prevod v ta jezik ni na voljo."
  },
  "sv": {
    "name": "Svenska", "translate": "Översätt spelet på den här enheten",
    "free": "Helt gratis och med öppen källkod", "players": "Brädspel online för 2–8 spelare",
    "guide": "Spelguide", "support": "Hjälp", "privacy": "Integritet",
    "store": "Delta i betatestet via TestFlight", "apk": "Hämta APK för Android",
    "login": "Logga in", "account": "Konto", "settings": "Inställningar", "appearance": "Utseende",
    "help": "Så spelar du", "developer": "Utvecklarläge", "show": "Visa lösenord", "hide": "Dölj lösenord",
    "rule": "Välj ett namn med 3–{max} tecken (A–Z, a–z, siffror, understreck eller bindestreck) och ett lösenord med 8–128 tecken.",
    "online": "Spela online", "local": "Spela lokalt", "demo": "Se botarna spela", "editor": "Kartredigerare",
    "language": "Språk", "close": "Stäng", "fallback": "Spelet är på engelska.",
    "username": "Användarnamn", "password": "Lösenord", "signup": "Skapa konto", "resume": "Fortsätt spela",
    "recovery": "Vi ber inte om e-post och du kan inte återställa lösenordet. Förvara det säkert.",
    "round": "omgång {n}", "back": "Tillbaka till rum {code}", "reopen": "Öppna rum {code} igen",
    "closeRoom": "Stäng rummet permanent", "unavailable": "Översättning till det här språket är inte tillgänglig."
  },
  "ta": {
    "name": "தமிழ்", "translate": "இந்தச் சாதனத்தில் விளையாட்டை மொழிபெயர்",
    "free": "முற்றிலும் இலவசம், திறந்த மூல மென்பொருள்", "players": "2 முதல் 8 பேர் வரை விளையாடும் இணையப் பலகை விளையாட்டு",
    "guide": "விளையாட்டு வழிகாட்டி", "support": "உதவி", "privacy": "தனியுரிமை",
    "store": "TestFlight மூலம் பீட்டா சோதனையில் சேரவும்", "apk": "Android APK-ஐப் பதிவிறக்கவும்",
    "login": "உள்நுழைக", "account": "கணக்கு", "settings": "அமைப்புகள்", "appearance": "தோற்றம்",
    "help": "விளையாடும் முறை", "developer": "டெவலப்பர் பயன்முறை", "show": "கடவுச்சொல்லைக் காட்டு", "hide": "கடவுச்சொல்லை மறை",
    "rule": "ஆங்கில எழுத்துகள், எண்கள், அடிக்கோடு அல்லது இணைப்புக்குறி கொண்டு 3 முதல் {max} எழுத்துகளில் பெயரைத் தேர்வு செய்யவும். கடவுச்சொல் 8 முதல் 128 எழுத்துகள் வரை இருக்க வேண்டும்.",
    "online": "இணையத்தில் விளையாடு", "local": "இந்தச் சாதனத்தில் விளையாடு", "demo": "பாட்கள் விளையாடுவதைப் பார்", "editor": "வரைபடத் திருத்தி",
    "language": "மொழி", "close": "மூடு", "fallback": "விளையாட்டு ஆங்கிலத்தில் இருக்கும்.",
    "username": "பயனர் பெயர்", "password": "கடவுச்சொல்", "signup": "கணக்கை உருவாக்கு", "resume": "விளையாட்டைத் தொடரவும்",
    "recovery": "மின்னஞ்சல் தேவையில்லை. கடவுச்சொல்லை மீட்டெடுக்க முடியாது. அதைப் பாதுகாப்பாக வைத்திருக்கவும்.",
    "round": "சுற்று {n}", "back": "{code} அறைக்குத் திரும்பு", "reopen": "{code} அறையை மீண்டும் திற",
    "closeRoom": "அறையை நிரந்தரமாக மூடு", "unavailable": "இந்த மொழியில் மொழிபெயர்ப்பு கிடைக்கவில்லை."
  },
  "te": {
    "name": "తెలుగు", "translate": "ఈ పరికరంలో ఆటను అనువదించండి",
    "free": "పూర్తిగా ఉచితం, ఓపెన్ సోర్స్", "players": "2 నుంచి 8 మంది ఆడగల ఆన్‌లైన్ బోర్డు గేమ్",
    "guide": "ఆట మార్గదర్శిని", "support": "సహాయం", "privacy": "గోప్యత",
    "store": "TestFlight ద్వారా బీటా పరీక్షలో చేరండి", "apk": "Android కోసం APK డౌన్‌లోడ్ చేయండి",
    "login": "లాగిన్", "account": "ఖాతా", "settings": "సెట్టింగ్‌లు", "appearance": "రూపం",
    "help": "ఆడే విధానం", "developer": "డెవలపర్ మోడ్", "show": "పాస్‌వర్డ్ చూపించు", "hide": "పాస్‌వర్డ్ దాచు",
    "rule": "ఆంగ్ల అక్షరాలు, అంకెలు, అండర్‌స్కోర్ లేదా హైఫన్‌తో 3 నుంచి {max} అక్షరాల పేరు ఎంచుకోండి. పాస్‌వర్డ్ 8 నుంచి 128 అక్షరాలు ఉండాలి.",
    "online": "ఆన్‌లైన్‌లో ఆడండి", "local": "ఈ పరికరంలో ఆడండి", "demo": "బాట్‌ల ఆట చూడండి", "editor": "మ్యాప్ ఎడిటర్",
    "language": "భాష", "close": "మూసివేయండి", "fallback": "ఆట ఆంగ్లంలో ఉంటుంది.",
    "username": "వినియోగదారు పేరు", "password": "పాస్‌వర్డ్", "signup": "ఖాతా సృష్టించండి", "resume": "ఆట కొనసాగించండి",
    "recovery": "ఈమెయిల్ అవసరం లేదు. పాస్‌వర్డ్‌ను తిరిగి పొందలేరు. దాన్ని సురక్షితంగా ఉంచండి.",
    "round": "రౌండ్ {n}", "back": "{code} గదికి తిరిగి వెళ్లండి", "reopen": "{code} గదిని మళ్లీ తెరవండి",
    "closeRoom": "గదిని శాశ్వతంగా మూసివేయండి", "unavailable": "ఈ భాషలో అనువాదం అందుబాటులో లేదు."
  },
  "th": {
    "name": "ไทย", "translate": "แปลเกมบนอุปกรณ์นี้",
    "free": "ฟรีทั้งหมดและเป็นโอเพนซอร์ส", "players": "บอร์ดเกมออนไลน์สำหรับ 2–8 คน",
    "guide": "คู่มือเกม", "support": "ช่วยเหลือ", "privacy": "ความเป็นส่วนตัว",
    "store": "เข้าร่วมการทดสอบเบต้าผ่าน TestFlight", "apk": "ดาวน์โหลด APK สำหรับ Android",
    "login": "เข้าสู่ระบบ", "account": "บัญชี", "settings": "การตั้งค่า", "appearance": "ลักษณะที่ปรากฏ",
    "help": "วิธีเล่น", "developer": "โหมดนักพัฒนา", "show": "แสดงรหัสผ่าน", "hide": "ซ่อนรหัสผ่าน",
    "rule": "ตั้งชื่อให้ยาว 3–{max} ตัว โดยใช้ตัวอักษรอังกฤษ ตัวเลข ขีดล่าง หรือขีดกลาง และตั้งรหัสผ่านยาว 8–128 ตัว",
    "online": "เล่นออนไลน์", "local": "เล่นบนอุปกรณ์นี้", "demo": "ดูบอตเล่นกัน", "editor": "ตัวแก้ไขแผนที่",
    "language": "ภาษา", "close": "ปิด", "fallback": "ตัวเกมใช้ภาษาอังกฤษ",
    "username": "ชื่อผู้ใช้", "password": "รหัสผ่าน", "signup": "สร้างบัญชี", "resume": "เล่นต่อ",
    "recovery": "ไม่ต้องใช้อีเมลและไม่สามารถกู้คืนรหัสผ่านได้ โปรดเก็บรหัสผ่านไว้ให้ปลอดภัย",
    "round": "รอบที่ {n}", "back": "กลับห้อง {code}", "reopen": "เปิดห้อง {code} อีกครั้ง",
    "closeRoom": "ปิดห้องถาวร", "unavailable": "ยังแปลเป็นภาษานี้ไม่ได้"
  },
  "tr": {
    "name": "Türkçe", "translate": "Oyunu bu cihazda çevir",
    "free": "Tamamen ücretsiz ve açık kaynaklı", "players": "2–8 kişilik çevrimiçi masa oyunu",
    "guide": "Oyun rehberi", "support": "Destek", "privacy": "Gizlilik",
    "store": "TestFlight ile beta testine katılın", "apk": "Android APK dosyasını indir",
    "login": "Giriş yap", "account": "Hesap", "settings": "Ayarlar", "appearance": "Görünüm",
    "help": "Nasıl oynanır", "developer": "Geliştirici modu", "show": "Parolayı göster", "hide": "Parolayı gizle",
    "rule": "3–{max} karakterlik bir ad (A–Z, a–z, rakam, alt çizgi veya kısa çizgi) ve 8–128 karakterlik bir parola seç.",
    "online": "Çevrimiçi oyna", "local": "Bu cihazda oyna", "demo": "Botların oyununu izle", "editor": "Harita düzenleyici",
    "language": "Dil", "close": "Kapat", "fallback": "Oyun İngilizce oynanır.",
    "username": "Kullanıcı adı", "password": "Parola", "signup": "Hesap oluştur", "resume": "Oyuna devam et",
    "recovery": "E-posta gerekmez ve parolanı kurtaramazsın. Parolanı güvenli bir yerde sakla.",
    "round": "{n}. tur", "back": "{code} odasına dön", "reopen": "{code} odasını yeniden aç",
    "closeRoom": "Odayı kalıcı olarak kapat", "unavailable": "Bu dil için çeviri kullanılamıyor."
  },
  "uk": {
    "name": "Українська", "translate": "Перекласти гру на цьому пристрої",
    "free": "Цілком безкоштовна гра з відкритим кодом", "players": "Настільна гра онлайн для 2–8 гравців",
    "guide": "Посібник із гри", "support": "Підтримка", "privacy": "Конфіденційність",
    "store": "Долучитися до бета-тестування в TestFlight", "apk": "Завантажити APK для Android",
    "login": "Увійти", "account": "Обліковий запис", "settings": "Налаштування", "appearance": "Оформлення",
    "help": "Як грати", "developer": "Режим розробника", "show": "Показати пароль", "hide": "Приховати пароль",
    "rule": "Виберіть ім’я довжиною від 3 до {max} символів (латинські літери, цифри, підкреслення або дефіси) і пароль від 8 до 128 символів.",
    "online": "Грати онлайн", "local": "Грати на цьому пристрої", "demo": "Дивитися гру ботів", "editor": "Редактор мап",
    "language": "Мова", "close": "Закрити", "fallback": "Гра англійською мовою.",
    "username": "Ім’я користувача", "password": "Пароль", "signup": "Створити обліковий запис", "resume": "Продовжити гру",
    "recovery": "Електронна пошта не потрібна. Відновити пароль неможливо, тому збережіть його в надійному місці.",
    "round": "раунд {n}", "back": "Повернутися до кімнати {code}", "reopen": "Знову відкрити кімнату {code}",
    "closeRoom": "Закрити кімнату назавжди", "unavailable": "Переклад цією мовою недоступний."
  },
  "vi": {
    "name": "Tiếng Việt", "translate": "Dịch trò chơi trên thiết bị này",
    "free": "Hoàn toàn miễn phí và mã nguồn mở", "players": "Trò chơi trên bàn trực tuyến cho 2–8 người",
    "guide": "Hướng dẫn trò chơi", "support": "Hỗ trợ", "privacy": "Quyền riêng tư",
    "store": "Tham gia thử nghiệm beta trên TestFlight", "apk": "Tải APK cho Android",
    "login": "Đăng nhập", "account": "Tài khoản", "settings": "Cài đặt", "appearance": "Giao diện",
    "help": "Cách chơi", "developer": "Chế độ nhà phát triển", "show": "Hiện mật khẩu", "hide": "Ẩn mật khẩu",
    "rule": "Chọn tên dài 3–{max} ký tự (chữ cái không dấu, chữ số, dấu gạch dưới hoặc gạch nối) và mật khẩu dài 8–128 ký tự.",
    "online": "Chơi trực tuyến", "local": "Chơi trên thiết bị này", "demo": "Xem bot chơi", "editor": "Trình chỉnh sửa bản đồ",
    "language": "Ngôn ngữ", "close": "Đóng", "fallback": "Trò chơi dùng tiếng Anh.",
    "username": "Tên người dùng", "password": "Mật khẩu", "signup": "Tạo tài khoản", "resume": "Chơi tiếp",
    "recovery": "Không cần email và không thể khôi phục mật khẩu. Hãy giữ mật khẩu ở nơi an toàn.",
    "round": "vòng {n}", "back": "Quay lại phòng {code}", "reopen": "Mở lại phòng {code}",
    "closeRoom": "Đóng phòng vĩnh viễn", "unavailable": "Chưa có bản dịch cho ngôn ngữ này."
  },
  "zh": {
    "name": "简体中文", "translate": "在此设备上翻译游戏",
    "free": "完全免费，源代码开放", "players": "适合 2 至 8 人的在线桌游",
    "guide": "游戏指南", "support": "帮助与支持", "privacy": "隐私",
    "store": "通过 TestFlight 加入 Beta 测试", "apk": "下载 Android 版 APK",
    "login": "登录", "account": "账号", "settings": "设置", "appearance": "外观",
    "help": "玩法介绍", "developer": "开发者模式", "show": "显示密码", "hide": "隐藏密码",
    "rule": "用户名为 3 至 {max} 个字符，仅限英文字母、数字、下划线或连字符。密码为 8 至 128 个字符。",
    "online": "在线游戏", "local": "本地游戏", "demo": "观看电脑对战", "editor": "地图编辑器",
    "language": "语言", "close": "关闭", "fallback": "游戏中使用英语。",
    "username": "用户名", "password": "密码", "signup": "创建账号", "resume": "继续游戏",
    "recovery": "无需电子邮箱，密码无法找回。请妥善保管密码。",
    "round": "第 {n} 轮", "back": "返回房间 {code}", "reopen": "重新开启房间 {code}",
    "closeRoom": "永久关闭房间", "unavailable": "暂时无法翻译成该语言。"
  },
  "zh-Hant": {
    "name": "繁體中文", "translate": "在此裝置上翻譯遊戲",
    "free": "完全免費，開放原始碼", "players": "適合 2 至 8 人的線上桌遊",
    "guide": "遊戲指南", "support": "支援", "privacy": "隱私權",
    "store": "透過 TestFlight 加入 Beta 測試", "apk": "下載 Android 版 APK",
    "login": "登入", "account": "帳號", "settings": "設定", "appearance": "外觀",
    "help": "遊戲玩法", "developer": "開發者模式", "show": "顯示密碼", "hide": "隱藏密碼",
    "rule": "使用者名稱為 3 至 {max} 個字元，限用英文字母、數字、底線或連字號。密碼為 8 至 128 個字元。",
    "online": "線上遊玩", "local": "在此裝置遊玩", "demo": "觀看電腦對戰", "editor": "地圖編輯器",
    "language": "語言", "close": "關閉", "fallback": "遊戲內容為英文。",
    "username": "使用者名稱", "password": "密碼", "signup": "建立帳號", "resume": "繼續遊戲",
    "recovery": "無須電子郵件，密碼無法復原。請妥善保管密碼。",
    "round": "第 {n} 輪", "back": "返回房間 {code}", "reopen": "重新開啟房間 {code}",
    "closeRoom": "永久關閉房間", "unavailable": "目前無法翻譯成此語言。"
  }
};
let developer = storage(devKey) === true;
let refreshTools;
let menuOnly;

const additional = Object.keys(homeCopy).filter(id => !LANGS.some(language => language.id === id))
  .sort((a, b) => homeCopy[a].name.localeCompare(homeCopy[b].name));
const labels = () => homeCopy[lang] || homeCopy.en;

// Keep device translations intact. Our partial dictionary only lives in
// memory and must never be mistaken for a downloaded game translation.
function useMenuLanguage(id, dictionary = cachedDeviceDictionary(id)) {
  const copy = homeCopy[id];
  menuOnly = dictionary ? null : id;
  setLang(id, {
    ...dictionary,
    'Play online with friends': copy.online,
    'Play local (hotseat + bots)': copy.local,
    'Continue game (round {n})': copy.resume + ' (' + copy.round + ')',
    'Back to room {code}': copy.back,
    'Reopen room {code} (round {n})': copy.reopen + ' (' + copy.round + ')',
    'Close that room for good': copy.closeRoom,
    'Watch a bot game': copy.demo,
    'Map editor': copy.editor,
    'How to play': copy.help,
    Language: copy.language,
    Account: copy.account,
    Settings: copy.settings,
    Appearance: copy.appearance,
    Close: copy.close,
    'Sign in': copy.login,
    'Create account': copy.signup,
    Username: copy.username,
    Password: copy.password,
    'No email or password recovery. Keep your password safe.': copy.recovery,
  });
}

// The pinned client restores only complete catalogs. Restore a menu-only
// selection from the same preference, without requesting a language pack.
let savedLanguage;
try { savedLanguage = localStorage.getItem('katanittes.lang'); } catch {}
if (additional.includes(savedLanguage)) useMenuLanguage(savedLanguage);

function localizeHome() {
  const copy = labels();
  tagline.lang = downloads.lang = links.querySelector('nav').lang = lang;
  tagline.firstChild.data = copy.free;
  tagline.lastChild.data = copy.players;
  const [store, apk] = downloads.querySelectorAll('img');
  store.alt = copy.store;
  apk.alt = copy.apk;
  for (const path of ['guide', 'support', 'privacy']) {
    links.querySelector('a[href$="/' + path + '/"]').textContent = copy[path];
  }
}
localizeHome();

function prepareLanguages(menu) {
  const picker = menu.querySelector('#lang');
  const copy = labels();
  // The pinned picker gates extra choices on Translator availability.
  // Leave built-in choices and their original event handler alone.
  picker.querySelector('optgroup')?.remove();
  for (const id of additional) {
    const name = homeCopy[id].name;
    picker.append(languages.languageOption?.({ id, name }) ?? h('option', { value: id, lang: id }, name));
  }
  picker.value = lang;
  picker.addEventListener('change', event => {
    const id = picker.value;
    if (!additional.includes(id)) return;
    event.stopImmediatePropagation();
    useMenuLanguage(id);
    App.go('menu');
  }, { capture: true });
  if (lang !== menuOnly) return;

  const note = h('p', { id: 'game-language', role: 'status' }, copy.fallback);
  picker.setAttribute('aria-describedby', note.id);
  tagline.after(note);
  if (!globalThis.Translator?.create) return;
  // Only an explicit request can start on-device translation. The menu
  // stays usable if a language or download is unavailable.
  const translate = h('button', { type: 'button', id: 'translate-game', onclick: async () => {
    const id = lang;
    translate.disabled = true;
    translate.textContent = copy.translate + '…';
    try {
      const dictionary = await translateDictionary(id);
      if (!picker.isConnected || lang !== id) return;
      useMenuLanguage(id, dictionary);
      App.go('menu');
    } catch {
      translate.disabled = false;
      translate.textContent = copy.translate;
      note.firstChild.data = copy.unavailable + ' ' + copy.fallback;
    }
  } }, copy.translate);
  note.append(' ', translate);
}

// Keep the original actions and translations. Reattach them when the user
// changes settings, without restarting the board.
function prepareTools(menu) {
  const copy = labels();
  const top = menu.querySelector('.menu-top-actions');
  const kingdom = menu.querySelector('.menu-kingdom');
  const [settings, appearance] = top.querySelectorAll('button');
  for (const [button, icon, label] of [[settings, 'settings', copy.settings], [appearance, 'appearance', copy.appearance]]) {
    button.id = 'menu-' + icon;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.replaceChildren(controlIcon(icon), h('span', null, label));
  }
  const login = h('button', { id: 'menu-account', type: 'button', class: 'btn ghost', 'aria-haspopup': 'dialog',
    onclick() {
      personalSettings();
      document.querySelector('dialog.personal-dialog[open]').classList.add('account-dialog');
    } });
  top.prepend(login);
  const tools = menu.querySelector('.menu-tools');
  const local = menu.querySelector('.menu-play:not(.primary)');
  const action = name => Array.from(tools.children).find(button => button.textContent.trim() === t(name));
  const editor = action('Map editor');
  const demo = action('Watch a bot game');
  refreshTools = () => {
    const profile = accountBadge();
    login.toggleAttribute('data-signed-in', !!profile);
    login.title = profile ? copy.account + ' · ' + profile.username : copy.login;
    if (profile) {
      const flag = flagImg(profile.flag, 20);
      flag.alt = '';
      login.replaceChildren(flag, h('bdi', { dir: 'ltr' }, profile.username));
    } else login.textContent = copy.login;
    const visible = [profile && editor, developer && demo].filter(Boolean);
    tools.replaceChildren(...visible);
    const buttons = menu.querySelector('.menu-buttons');
    if (developer) buttons.append(local);
    else local.remove();
    if (visible.length) buttons.append(tools);
    else tools.remove();
  };
  // Keep the pinned client's profile event target. Name entry already lives
  // in the room setup, and the account dialog owns the flag editor.
  kingdom.hidden = true;
  kingdom.replaceChildren();
  refreshTools();
  // Re-read the verified profile on restore, expiration and account edits.
  kingdom.addEventListener('profile-loaded', () => {
    kingdom.replaceChildren();
    refreshTools();
  });
}

// The pinned account form predates the shorter signup limit. Validate the
// whole field in each mode so pasting an existing username never shortens it.
function configureUsername(form) {
  const field = form.querySelector('input[autocomplete="username"]');
  const hint = form.querySelector('p');
  const status = form.closest('.account-panel').querySelector('.account-status');
  const loginHint = labels().rule.replace('{max}', '24');
  const signupHint = labels().rule.replace('{max}', '16');
  hint.firstChild.textContent = signupHint;
  field.removeAttribute('maxlength');
  function updateLimit() {
    field.pattern = '[A-Za-z0-9_\\-]{3,' + (hint.hidden ? 24 : 16) + '}';
    field.title = hint.hidden ? loginHint : signupHint;
  }
  updateLimit();
  form.querySelector('.row button[type="button"]').addEventListener('click', updateLimit);
  field.addEventListener('invalid', () => { status.textContent = field.title; });
  field.addEventListener('input', () => { status.textContent = ''; });
}

function passwordControl(field) {
  const form = field.form;
  const copy = labels();
  const icon = controlIcon('eye');
  icon.append(s('path', { class: 'eye-slash', d: 'M3 3l18 18' }));
  field.id = form.matches('.account-signin') ? 'account-password' : 'delete-account-password';
  const button = h('button', { class: 'password-reveal', type: 'button', 'aria-controls': field.id,
    onmousedown: event => event.preventDefault(), onclick: () => reveal(field.type === 'password'),
  }, icon);
  function reveal(shown) {
    field.type = shown ? 'text' : 'password';
    button.title = shown ? copy.hide : copy.show;
    button.setAttribute('aria-label', button.title);
  }
  const label = field.closest('label');
  label.htmlFor = field.id;
  const group = h('div', { class: 'password-control' });
  label.replaceWith(group);
  group.append(label, h('div', { class: 'password-field' }, field, button));
  reveal(false);
  form.querySelector('.row button[type="button"]')?.addEventListener('click', () => reveal(false));
  form.closest('details')?.addEventListener('toggle', () => reveal(false));
}

function addSettings(dialog) {
  const copy = labels();
  const accountOnly = dialog.classList.contains('account-dialog');
  const heading = dialog.querySelector('.account-head');
  const panel = dialog.querySelector('.account-panel');
  dialog.querySelector('#personal-title').textContent = accountOnly ? copy.account : copy.settings;
  if (accountOnly) {
    // Reuse the pinned client's original form, validation and account editor.
    dialog.replaceChildren(heading, panel);
    heading.querySelector('button').focus({ preventScroll: true });
  } else {
    if (app.querySelector(':scope > .menu')) panel.remove();
    const help = h('button', { type: 'button', id: 'menu-help', class: 'btn ghost', onclick: showHelp },
      controlIcon('help'), copy.help);
    const toggle = h('input', { id: 'developer-mode', type: 'checkbox', checked: developer, onchange() {
      developer = toggle.checked;
      storage(devKey, developer);
      refreshTools?.();
    } });
    heading.after(help);
    dialog.querySelector('.account-links').replaceWith(
      h('label', { class: 'mix-toggle' }, copy.developer, toggle),
      h('div', { class: 'settings-resources' }, links.cloneNode(true), creditLine()));
  }
  // Only trust the account view after the client's session check has settled.
  // A remembered username by itself cannot establish an active session.
  let configuredForm;
  const sync = () => {
    if (!dialog.contains(panel)) return;
    // This release passes a null record to replaceChildren for new accounts.
    const record = panel.querySelector('.account-stats')?.nextSibling;
    if (record?.nodeType === Node.TEXT_NODE && record.data === 'null') record.remove();
    for (const field of panel.querySelectorAll('input[type="password"]:not([id])')) passwordControl(field);
    const form = panel.querySelector('.account-signin');
    if (form && form !== configuredForm) {
      configureUsername(form);
      configuredForm = form;
    }
    refreshTools?.();
  };
  const observer = new MutationObserver(sync);
  if (dialog.contains(panel)) {
    // Keep the form mounted while its request finishes and the session updates.
    const close = heading.querySelector('button');
    const busy = new MutationObserver(() => { close.disabled = panel.inert; });
    busy.observe(panel, { attributes: true, attributeFilter: ['inert'] });
    dialog.addEventListener('cancel', event => { if (panel.inert) event.preventDefault(); });
    dialog.addEventListener('close', () => busy.disconnect(), { once: true });
    observer.observe(panel, { childList: true });
    sync();
  }
  dialog.addEventListener('close', () => {
    observer.disconnect();
    sync();
  }, { capture: true, once: true });
}

function updateMenu() {
  const screen = app.firstElementChild;
  if (!screen || screen.id === 'loading') return;
  const menu = screen.matches('.menu');
  refreshTools = null;
  if (menu) {
    localizeHome();
    screen.querySelector('.logo').append(tagline);
    screen.querySelector('.menu-downloads')?.replaceWith(downloads);
    screen.querySelector('.menu-foot')?.remove();
    prepareLanguages(screen);
    prepareTools(screen);
  } else if (lang === menuOnly) {
    screen.lang = 'en';
    screen.dir = 'ltr';
  }
  // The pinned game path keeps existing room and shared-map invitations valid.
  const path = menu && !isInvitation ? home.pathname : app.dataset.release;
  if (location.pathname !== path) history.replaceState(history.state, '', path + home.search + home.hash);
}

window.addEventListener('storage', event => {
  if (event.key === devKey || event.key === null) {
    developer = storage(devKey) === true;
    const toggle = document.getElementById('developer-mode');
    if (toggle) toggle.checked = developer;
    refreshTools?.();
  }
});

new MutationObserver(updateMenu).observe(app, { childList: true });
new MutationObserver(changes => {
  for (const change of changes) {
    for (const node of change.addedNodes) {
      if (node.matches?.('dialog.personal-dialog')) addSettings(node);
    }
  }
}).observe(document.body, { childList: true });

// BoardView consumes pointer gestures and wheel events on playable boards.
// Keep browser scrolling intact everywhere else, including modal dialogs.
document.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
document.addEventListener('wheel', event => {
  if (event.ctrlKey && !event.target.closest?.('.board-wrap .board-svg')) event.preventDefault();
}, { passive: false });
