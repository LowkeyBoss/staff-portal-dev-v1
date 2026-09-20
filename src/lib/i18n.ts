/**
 * Centralized interface translations (Phase 4H).
 *
 * English is the source of truth and the fallback for every key. Other locales
 * cover the highest-traffic interface strings; missing keys always fall back to
 * English at runtime, never to machine-translated guesses. Author content
 * (bios, notes, summaries, announcements) is never translated here: members
 * write it in their own words.
 *
 * Coverage is documented in docs/translations.md and kept honest: a locale is
 * listed with the share of the dictionary it actually covers.
 */

import { DEFAULT_APPEARANCE } from "./types";

export { DEFAULT_APPEARANCE };

export interface SupportedLanguage {
  code: string;
  label: string;
  /** Rough share of the UI dictionary translated, kept honest for the settings page. */
  coverage: number;
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: "en", label: "English", coverage: 1 },
  { code: "es", label: "Español", coverage: 0.35 },
  { code: "tl", label: "Filipino", coverage: 0.3 },
  { code: "fr", label: "Français", coverage: 0.3 },
  { code: "de", label: "Deutsch", coverage: 0.3 },
  { code: "ja", label: "日本語", coverage: 0.3 },
];

/** Keys used across the persistent shell and high-traffic pages. */
const EN: Record<string, string> = {
  "nav.dashboard": "Dashboard",
  "nav.directory": "Directory",
  "nav.teams": "Teams",
  "nav.training": "Training",
  "nav.evaluations": "Evaluations",
  "nav.standing": "Standing",
  "nav.management": "Management",
  "nav.mentorship": "Mentorship",
  "nav.audit": "Audit log",
  "nav.settings": "Settings",
  "nav.history": "History",
  "nav.profile": "My profile",
  "nav.changelog": "Changelog",
  "nav.handbook": "Handbook",
  "nav.resources": "Resources",
  "nav.requests": "Requests",
  "nav.suggestions": "Suggestions",
  "nav.announcements": "Announcements",
  "nav.logout": "Sign out",
  "common.loading": "Loading",
  "common.error": "Something went wrong",
  "common.retry": "Try again",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.search": "Search",
  "common.settings": "Settings",
  "common.integration": "This workflow is awaiting its persistent backend.",
  "settings.language": "Language",
  "settings.languageHint": "Interface language. Content written by members stays as authored.",
  "settings.effects": "Animations and effects",
  "settings.effectsHint": "Full effects, reduced motion that follows your system preference, or none at all.",
  "settings.effectsEnabled": "Enabled",
  "settings.effectsReduced": "Reduced",
  "settings.effectsDisabled": "Disabled",
  "settings.sidebar": "Navigation position",
  "settings.sidebarHint": "Where the persistent navigation is docked on desktop.",
  "sidebar.left": "Left",
  "sidebar.right": "Right",
  "sidebar.top": "Top",
  "sidebar.bottom": "Bottom",
};

type Dictionary = Record<string, string>;

const ES: Dictionary = {
  "nav.dashboard": "Panel",
  "nav.directory": "Directorio",
  "nav.teams": "Equipos",
  "nav.training": "Capacitación",
  "nav.evaluations": "Evaluaciones",
  "nav.standing": "Nivel",
  "nav.management": "Gestión",
  "nav.mentorship": "Mentoría",
  "nav.audit": "Registro de auditoría",
  "nav.settings": "Ajustes",
  "nav.history": "Historial",
  "nav.profile": "Mi perfil",
  "nav.changelog": "Cambios",
  "nav.handbook": "Manual",
  "nav.resources": "Recursos",
  "nav.requests": "Solicitudes",
  "nav.suggestions": "Sugerencias",
  "nav.announcements": "Anuncios",
  "nav.logout": "Cerrar sesión",
  "common.loading": "Cargando",
  "common.error": "Algo salió mal",
  "common.retry": "Reintentar",
  "common.save": "Guardar",
  "common.cancel": "Cancelar",
  "common.search": "Buscar",
  "common.settings": "Ajustes",
  "common.integration": "Este flujo espera su backend persistente.",
  "settings.language": "Idioma",
  "settings.languageHint": "Idioma de la interfaz. El contenido de los miembros se mantiene tal como se escribió.",
  "settings.effects": "Animaciones y efectos",
  "settings.effectsHint": "Efectos completos, movimiento reducido según tu sistema, o ninguno.",
  "settings.effectsEnabled": "Activados",
  "settings.effectsReduced": "Reducidos",
  "settings.effectsDisabled": "Desactivados",
  "settings.sidebar": "Posición de navegación",
  "settings.sidebarHint": "Dónde se acopla la navegación persistente en escritorio.",
  "sidebar.left": "Izquierda",
  "sidebar.right": "Derecha",
  "sidebar.top": "Arriba",
  "sidebar.bottom": "Abajo",
};

const TL: Dictionary = {
  "nav.dashboard": "Dashboard",
  "nav.directory": "Direktoryo",
  "nav.teams": "Mga Koponan",
  "nav.training": "Pagsasanay",
  "nav.evaluations": "Mga Pagtataya",
  "nav.standing": "Katayuan",
  "nav.management": "Pamamahala",
  "nav.mentorship": "Pagmamentor",
  "nav.audit": "Tala ng audit",
  "nav.settings": "Mga Setting",
  "nav.history": "Kasaysayan",
  "nav.profile": "Aking profile",
  "nav.changelog": "Mga Pagbabago",
  "nav.handbook": "Manwal",
  "nav.resources": "Mga Sanggunian",
  "nav.requests": "Mga Kahilingan",
  "nav.suggestions": "Mga Mungkahi",
  "nav.announcements": "Mga Anunsyo",
  "nav.logout": "Sign out",
  "common.loading": "Naglo-load",
  "common.error": "May naganap na error",
  "common.retry": "Subukang muli",
  "common.save": "I-save",
  "common.cancel": "Kanselahin",
  "common.search": "Hanapin",
  "common.settings": "Mga Setting",
  "common.integration": "Ang daloy na ito ay naghihintay ng persistent backend.",
  "settings.language": "Wika",
  "settings.languageHint": "Wika ng interface. Ang nilalaman ng miyembro ay nananatili orihinal.",
  "settings.effects": "Mga animasyon at efekto",
  "settings.effectsHint": "Buong efekto, binawasang galaw ayon sa system preference, o wala.",
  "settings.effectsEnabled": "Naka-enable",
  "settings.effectsReduced": "Binawasan",
  "settings.effectsDisabled": "Naka-disable",
  "settings.sidebar": "Lokasyon ng navigation",
  "settings.sidebarHint": "Saan nakadikit ang persistent navigation sa desktop.",
  "sidebar.left": "Kaliwa",
  "sidebar.right": "Kanan",
  "sidebar.top": "Itaas",
  "sidebar.bottom": "Ibaba",
};

const FR: Dictionary = {
  "nav.dashboard": "Tableau de bord",
  "nav.directory": "Annuaire",
  "nav.teams": "Équipes",
  "nav.training": "Formation",
  "nav.evaluations": "Évaluations",
  "nav.standing": "Niveau",
  "nav.management": "Gestion",
  "nav.mentorship": "Mentorat",
  "nav.audit": "Journal d'audit",
  "nav.settings": "Paramètres",
  "nav.history": "Historique",
  "nav.profile": "Mon profil",
  "nav.changelog": "Journal des versions",
  "nav.handbook": "Manuel",
  "nav.resources": "Ressources",
  "nav.requests": "Demandes",
  "nav.suggestions": "Suggestions",
  "nav.announcements": "Annonces",
  "nav.logout": "Se déconnecter",
  "common.loading": "Chargement",
  "common.error": "Une erreur est survenue",
  "common.retry": "Réessayer",
  "common.save": "Enregistrer",
  "common.cancel": "Annuler",
  "common.search": "Rechercher",
  "common.settings": "Paramètres",
  "common.integration": "Ce flux attend son backend persistant.",
  "settings.language": "Langue",
  "settings.languageHint": "Langue de l'interface. Le contenu des membres reste tel qu'écrit.",
  "settings.effects": "Animations et effets",
  "settings.effectsHint": "Effets complets, mouvement réduit selon votre système, ou aucun.",
  "settings.effectsEnabled": "Activés",
  "settings.effectsReduced": "Réduits",
  "settings.effectsDisabled": "Désactivés",
  "settings.sidebar": "Position de la navigation",
  "settings.sidebarHint": "Où la navigation persistante est ancrée sur ordinateur.",
  "sidebar.left": "Gauche",
  "sidebar.right": "Droite",
  "sidebar.top": "Haut",
  "sidebar.bottom": "Bas",
};

const DE: Dictionary = {
  "nav.dashboard": "Übersicht",
  "nav.directory": "Verzeichnis",
  "nav.teams": "Teams",
  "nav.training": "Schulung",
  "nav.evaluations": "Auswertungen",
  "nav.standing": "Stufe",
  "nav.management": "Verwaltung",
  "nav.mentorship": "Mentoring",
  "nav.audit": "Audit-Protokoll",
  "nav.settings": "Einstellungen",
  "nav.history": "Verlauf",
  "nav.profile": "Mein Profil",
  "nav.changelog": "Änderungsprotokoll",
  "nav.handbook": "Handbuch",
  "nav.resources": "Ressourcen",
  "nav.requests": "Anfragen",
  "nav.suggestions": "Vorschläge",
  "nav.announcements": "Ankündigungen",
  "nav.logout": "Abmelden",
  "common.loading": "Wird geladen",
  "common.error": "Etwas ist schiefgelaufen",
  "common.retry": "Erneut versuchen",
  "common.save": "Speichern",
  "common.cancel": "Abbrechen",
  "common.search": "Suchen",
  "common.settings": "Einstellungen",
  "common.integration": "Dieser Ablauf wartet auf sein persistentes Backend.",
  "settings.language": "Sprache",
  "settings.languageHint": "Sprache der Oberfläche. Inhalte der Mitglieder bleiben unverändert.",
  "settings.effects": "Animationen und Effekte",
  "settings.effectsHint": "Volle Effekte, reduzierte Bewegung nach Systemeinstellung oder keine.",
  "settings.effectsEnabled": "Aktiviert",
  "settings.effectsReduced": "Reduziert",
  "settings.effectsDisabled": "Deaktiviert",
  "settings.sidebar": "Position der Navigation",
  "settings.sidebarHint": "Wo die dauerhafte Navigation am Desktop angedockt ist.",
  "sidebar.left": "Links",
  "sidebar.right": "Rechts",
  "sidebar.top": "Oben",
  "sidebar.bottom": "Unten",
};

const JA: Dictionary = {
  "nav.dashboard": "ダッシュボード",
  "nav.directory": "メンバー一覧",
  "nav.teams": "チーム",
  "nav.training": "トレーニング",
  "nav.evaluations": "評価",
  "nav.standing": "スタンディング",
  "nav.management": "管理",
  "nav.mentorship": "メンターシップ",
  "nav.audit": "監査ログ",
  "nav.settings": "設定",
  "nav.history": "履歴",
  "nav.profile": "マイプロフィール",
  "nav.changelog": "変更履歴",
  "nav.handbook": "ハンドブック",
  "nav.resources": "リソース",
  "nav.requests": "リクエスト",
  "nav.suggestions": "提案",
  "nav.announcements": "お知らせ",
  "nav.logout": "サインアウト",
  "common.loading": "読み込み中",
  "common.error": "問題が発生しました",
  "common.retry": "再試行",
  "common.save": "保存",
  "common.cancel": "キャンセル",
  "common.search": "検索",
  "common.settings": "設定",
  "common.integration": "この機能は永続バックエンドを待っています。",
  "settings.language": "言語",
  "settings.languageHint": "インターフェースの言語。メンバーのコンテンツは原文のままです。",
  "settings.effects": "アニメーションと効果",
  "settings.effectsHint": "完全な効果、システム設定に従う減退した動き、またはなし。",
  "settings.effectsEnabled": "有効",
  "settings.effectsReduced": "減退",
  "settings.effectsDisabled": "無効",
  "settings.sidebar": "ナビゲーションの位置",
  "settings.sidebarHint": "デスクトップで永続ナビゲーションを固定する場所。",
  "sidebar.left": "左",
  "sidebar.right": "右",
  "sidebar.top": "上",
  "sidebar.bottom": "下",
};

const DICTIONARIES: Record<string, Dictionary> = { en: EN, es: ES, tl: TL, fr: FR, de: DE, ja: JA };

export function isSupportedLanguage(code: unknown): code is string {
  return typeof code === "string" && SUPPORTED_LANGUAGES.some((l) => l.code === code);
}

/** Translate `key` for `language`, falling back to English for anything missing. */
export function translate(key: string, language: string | null | undefined): string {
  const dict = language && DICTIONARIES[language];
  return (dict && dict[key]) || EN[key] || key;
}

/** Integral date/time formatting per language (uses the browser Intl tables). */
export function formatDateTime(value: string | Date, language: string | null | undefined, style: "date" | "time" | "datetime" = "date"): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const locale = language && language !== "en" ? (language === "tl" ? "fil-PH" : language) : undefined;
  if (Number.isNaN(d.getTime())) return "—";
  try {
    if (style === "time") return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(d);
    if (style === "datetime") return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(d);
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(d);
  }
}
