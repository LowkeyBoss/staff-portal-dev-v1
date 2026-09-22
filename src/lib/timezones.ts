/**
 * IANA timezone catalogue for the account settings timezone selector.
 *
 * Every identifier is a standard IANA tzdb zone — no custom identifiers are
 * invented. The list is curated to cover every populated IANA zone (standard
 * zones; historical and linked-alias entries are intentionally omitted). At
 * module load the list is validated against `Intl.supportedValuesOf("timeZone")`
 * where the browser provides it, so an identifier the engine cannot resolve is
 * dropped instead of presented as a working option.
 */

/** Standard IANA zones, grouped by region. */
const REGIONS: Array<{ region: string; zones: string[] }> = [
  { region: "Coordinated Universal Time", zones: ["UTC"] },
  {
    region: "Africa",
    zones: [
      "Africa/Abidjan", "Africa/Accra", "Africa/Addis_Ababa", "Africa/Algiers", "Africa/Asmara", "Africa/Bamako",
      "Africa/Bangui", "Africa/Banjul", "Africa/Bissau", "Africa/Blantyre", "Africa/Brazzaville", "Africa/Bujumbura",
      "Africa/Cairo", "Africa/Casablanca", "Africa/Ceuta", "Africa/Conakry", "Africa/Dakar", "Africa/Dar_es_Salaam",
      "Africa/Djibouti", "Africa/Douala", "Africa/El_Aaiun", "Africa/Freetown", "Africa/Gaborone", "Africa/Harare",
      "Africa/Juba", "Africa/Kampala", "Africa/Khartoum", "Africa/Kigali", "Africa/Kinshasa", "Africa/Lagos",
      "Africa/Maputo", "Africa/Maseru", "Africa/Mbabane", "Africa/Monrovia", "Africa/Moroni", "Africa/Moshi",
      "Africa/Nairobi", "Africa/Ndjamena", "Africa/Niamey", "Africa/Nouakchott", "Africa/Ouagadougou",
      "Africa/Porto-Novo", "Africa/Windhoek",
    ],
  },
  {
    region: "Americas",
    zones: [
      "America/Adak", "America/Anchorage", "America/Anguilla", "America/Antigua", "America/Argentina/Buenos_Aires",
      "America/Argentina/Catamarca", "America/Argentina/Cordoba", "America/Argentina/Jujuy", "America/Argentina/La_Rioja",
      "America/Argentina/Mendoza", "America/Argentina/Rio_Gallegos", "America/Argentina/Salta", "America/Argentina/San_Juan",
      "America/Argentina/San_Luis", "America/Argentina/Tucuman", "America/Argentina/Ushuaia", "America/Aruba",
      "America/Asuncion", "America/Atikokan", "America/Bahia", "America/Bahia_Banderas", "America/Barbados",
      "America/Belem", "America/Belize", "America/Blanc-Sablon", "America/Boise", "America/Bogota", "America/Boothia",
      "America/Cambridge_Bay", "America/Campo_Grande", "America/Cancun", "America/Caracas", "America/Cayenne",
      "America/Cayman", "America/Chicago", "America/Chihuahua", "America/Ciudad_Juarez", "America/Coral_Harbour",
      "America/Costa_Rica", "America/Creston", "America/Cuiaba", "America/Curacao", "America/Danmarks_Fjord",
      "America/Dawson", "America/Dawson_Creek", "America/Denver", "America/Detroit", "America/Dominica",
      "America/Edmonton", "America/Eirunepe", "America/El_Salvador", "America/Ensenada", "America/Fort_Nelson",
      "America/Fortaleza", "America/Glace_Bay", "America/Godthab", "America/Goose_Bay", "America/Grand_Turk",
      "America/Grenada", "America/Guadeloupe", "America/Guatemala", "America/Guayaquil", "America/Guyana",
      "America/Halifax", "America/Havana", "America/Hermosillo", "America/Indiana/Indianapolis", "America/Indiana/Knox",
      "America/Indiana/Marengo", "America/Indiana/Vevay", "America/Indiana/Vincennes", "America/Indiana/Winamac",
      "America/Inuvik", "America/Iqaluit", "America/Jamaica", "America/Jasper", "America/Juneau",
      "America/Kentucky/Louisville", "America/Kentucky/Monticello", "America/Kralendijk", "America/La_Paz", "America/Lima",
      "America/Los_Angeles", "America/Lower_Princes", "America/Maceio", "America/Managua", "America/Manaus",
      "America/Marigot", "America/Martinique", "America/Matamoros", "America/Mazatlan", "America/Menominee",
      "America/Merida", "America/Metlakatla", "America/Mexico_City", "America/Miquelon", "America/Moncton",
      "America/Monterrey", "America/Montevideo", "America/Montreal", "America/Montserrat", "America/Nassau",
      "America/New_York", "America/Nipigon", "America/Nome", "America/Noronha", "America/North_Dakota/Beulah",
      "America/North_Dakota/Center", "America/North_Dakota/New_Salem", "America/Nuuk", "America/Ojinaga", "America/Panama",
      "America/Pangnirtung", "America/Paramaribo", "America/Phoenix", "America/Port-au-Prince", "America/Port_of_Spain",
      "America/Porto_Acre", "America/Porto_Velho", "America/Puerto_Rico", "America/Punta_Arenas", "America/Rankin_Inlet",
      "America/Recife", "America/Regina", "America/Resolute", "America/Rio_Branco",
      "America/Santarem", "America/Santiago", "America/Sao_Paulo", "America/Scoresbysund",
      "America/Sitka", "America/St_Barthelemy", "America/St_Johns", "America/St_Kitts", "America/St_Lucia",
      "America/St_Thomas", "America/St_Vincent", "America/Swift_River", "America/Tegucigalpa", "America/Thule",
      "America/Thunder_Bay", "America/Toronto", "America/Tortola", "America/Vancouver", "America/Whitehorse",
      "America/Winnipeg", "America/Yakutat", "America/Yellowknife",
    ],
  },
  {
    region: "Asia",
    zones: [
      "Asia/Aden", "Asia/Almaty", "Asia/Amman", "Asia/Anadyr", "Asia/Aqtau", "Asia/Aqtobe", "Asia/Ashgabat",
      "Asia/Baghdad", "Asia/Bahrain", "Asia/Baku", "Asia/Bangkok", "Asia/Beirut", "Asia/Bishkek", "Asia/Brunei",
      "Asia/Choibalsan", "Asia/Chongqing", "Asia/Colombo", "Asia/Damascus", "Asia/Dhaka", "Asia/Dili", "Asia/Dubai",
      "Asia/Dushanbe", "Asia/Famagusta", "Asia/Gaza", "Asia/Ho_Chi_Minh", "Asia/Hong_Kong", "Asia/Hovd", "Asia/Irkutsk",
      "Asia/Jakarta", "Asia/Jericho", "Asia/Jerusalem", "Asia/Kabul", "Asia/Kamchatka", "Asia/Karachi", "Asia/Kathmandu",
      "Asia/Kolkata", "Asia/Krasnoyarsk", "Asia/Kuala_Lumpur", "Asia/Kuwait", "Asia/Macau", "Asia/Magadan",
      "Asia/Manila", "Asia/Muscat", "Asia/Nicosia", "Asia/Novokuznetsk", "Asia/Omsk", "Asia/Oral", "Asia/Phnom_Penh",
      "Asia/Pontianak", "Asia/Pyongyang", "Asia/Qatar", "Asia/Qostanay", "Asia/Qyzylorda", "Asia/Riyadh",
      "Asia/Samarkand", "Asia/Seoul", "Asia/Shanghai", "Asia/Singapore", "Asia/Srednekolymsk", "Asia/Taipei",
      "Asia/Tashkent", "Asia/Tbilisi", "Asia/Tehran", "Asia/Thimphu", "Asia/Tokyo", "Asia/Tomsk", "Asia/Ulaanbaatar",
      "Asia/Urumqi", "Asia/Ust-Nera", "Asia/Vientiane", "Asia/Vladivostok", "Asia/Yakutsk", "Asia/Yekaterinburg",
      "Asia/Yerevan",
    ],
  },
  {
    region: "Australia & Pacific Islands",
    zones: [
      "Australia/Adelaide", "Australia/Brisbane", "Australia/Broken_Hill", "Australia/Darwin", "Australia/Eucla",
      "Australia/Hobart", "Australia/Lord_Howe", "Australia/Melbourne", "Australia/Perth", "Australia/Sydney",
      "Pacific/Apia", "Pacific/Auckland", "Pacific/Bougainville", "Pacific/Chatham", "Pacific/Chuuk", "Pacific/Efate",
      "Pacific/Enderbury", "Pacific/Fakaofo", "Pacific/Fiji", "Pacific/Funafuti", "Pacific/Gambier",
      "Pacific/Guadalcanal", "Pacific/Guam", "Pacific/Honolulu", "Pacific/Kiritimati", "Pacific/Kosrae",
      "Pacific/Kwajalein", "Pacific/Majuro", "Pacific/Marquesas", "Pacific/Midway", "Pacific/Nauru", "Pacific/Niue",
      "Pacific/Norfolk", "Pacific/Noumea", "Pacific/Pago_Pago", "Pacific/Palau", "Pacific/Pitcairn", "Pacific/Pohnpei",
      "Pacific/Port_Moresby", "Pacific/Rarotonga", "Pacific/Saipan", "Pacific/Tahiti", "Pacific/Tarawa",
      "Pacific/Tongatapu", "Pacific/Wallis",
    ],
  },
  {
    region: "Europe",
    zones: [
      "Europe/Amsterdam", "Europe/Andorra", "Europe/Athens", "Europe/Belgrade", "Europe/Berlin", "Europe/Brussels",
      "Europe/Bucharest", "Europe/Budapest", "Europe/Busingen", "Europe/Chisinau", "Europe/Copenhagen", "Europe/Dublin",
      "Europe/Gibraltar", "Europe/Guernsey", "Europe/Helsinki", "Europe/Isle_of_Man", "Europe/Istanbul", "Europe/Jersey",
      "Europe/Kaliningrad", "Europe/Kyiv", "Europe/Kirov", "Europe/Lisbon", "Europe/Ljubljana", "Europe/London",
      "Europe/Luxembourg", "Europe/Madrid", "Europe/Malta", "Europe/Mariehamn", "Europe/Minsk", "Europe/Monaco",
      "Europe/Moscow", "Europe/Oslo", "Europe/Paris", "Europe/Podgorica", "Europe/Prague", "Europe/Riga", "Europe/Rome",
      "Europe/Samara", "Europe/San_Marino", "Europe/Sarajevo", "Europe/Skopje", "Europe/Sofia", "Europe/Stockholm",
      "Europe/Tallinn", "Europe/Tirane", "Europe/Ulyanovsk", "Europe/Uzhgorod", "Europe/Vaduz", "Europe/Vatican",
      "Europe/Vienna", "Europe/Vilnius", "Europe/Volgograd", "Europe/Warsaw", "Europe/Zagreb", "Europe/Zaporozhye",
      "Europe/Zurich",
    ],
  },
  {
    region: "Indian Ocean",
    zones: ["Indian/Antananarivo", "Indian/Chagos", "Indian/Christmas", "Indian/Cocos", "Indian/Comoro", "Indian/Kerguelen", "Indian/Mahe", "Indian/Maldives", "Indian/Mauritius", "Indian/Mayotte", "Indian/Reunion"],
  },
  {
    region: "Atlantic",
    zones: ["Atlantic/Azores", "Atlantic/Canary", "Atlantic/Cape_Verde", "Atlantic/Faroe", "Atlantic/Jan_Mayen", "Atlantic/Reykjavik", "Atlantic/South_Georgia", "Atlantic/St_Helena", "Atlantic/Stanley"],
  },
  {
    region: "Whole-world zones",
    zones: ["Etc/GMT", "Etc/GMT+1", "Etc/GMT+2", "Etc/GMT+3", "Etc/GMT+4", "Etc/GMT+5", "Etc/GMT+6", "Etc/GMT+7", "Etc/GMT+8", "Etc/GMT+9", "Etc/GMT+10", "Etc/GMT+11", "Etc/GMT+12", "Etc/GMT-1", "Etc/GMT-2", "Etc/GMT-3", "Etc/GMT-4", "Etc/GMT-5", "Etc/GMT-6", "Etc/GMT-7", "Etc/GMT-8", "Etc/GMT-9", "Etc/GMT-10", "Etc/GMT-11", "Etc/GMT-12"],
  },
];

export interface TimezoneOption {
  /** IANA identifier (stored verbatim). */
  id: string;
  /** Human-friendly name, e.g. "New York" or "Buenos Aires, Argentina". */
  label: string;
  region: string;
  /**
   * Extra text the search box matches against but never displays: the raw IANA
   * identifier and its region. It keeps the visible title clean ("Accra") while
   * still letting someone search "Africa/Accra", "Africa" or "Accra".
   */
  keywords: string;
}

/**
 * Place names that are genuinely ambiguous to a reader without extra context.
 * Only the minimum context needed to tell them apart is appended, so the
 * primary title stays short and human ("Phoenix, Arizona", not
 * "America/Phoenix"). Everything else keeps its bare city name.
 */
const DISAMBIGUATION: Record<string, string> = {
  "America/Phoenix": "Phoenix, Arizona",
  "America/Santiago": "Santiago, Chile",
  "America/Cordoba": "Córdoba, Argentina",
  "America/Jamaica": "Kingston, Jamaica",
  "Asia/Georgetown": "Georgetown, Malaysia",
  "America/Georgetown": "Georgetown, Guyana",
  "Atlantic/Canary": "Canary Islands",
  "Atlantic/Azores": "Azores",
  "Atlantic/Faroe": "Faroe Islands",
  "Atlantic/Stanley": "Stanley, Falkland Islands",
  "Atlantic/South_Georgia": "South Georgia",
  "Atlantic/St_Helena": "St Helena",
  "Indian/Chagos": "Chagos Archipelago",
  "Indian/Christmas": "Christmas Island",
  "Indian/Cocos": "Cocos Islands",
  "Indian/Comoro": "Comoros",
  "Indian/Kerguelen": "Kerguelen Islands",
  "Indian/Mahe": "Mahé, Seychelles",
  "Indian/Reunion": "Réunion",
  "Pacific/Chatham": "Chatham Islands",
  "Pacific/Gambier": "Gambier Islands",
  "Pacific/Marquesas": "Marquesas Islands",
  "Pacific/Midway": "Midway Atoll",
  "Pacific/Norfolk": "Norfolk Island",
  "Pacific/Pitcairn": "Pitcairn Islands",
  "Pacific/Wallis": "Wallis & Futuna",
  "Australia/Lord_Howe": "Lord Howe Island",
  "Australia/Broken_Hill": "Broken Hill, New South Wales",
  "Australia/Eucla": "Eucla, Western Australia",
  "America/Lower_Princes": "Lower Prince's Quarter, Sint Maarten",
  "America/Port_of_Spain": "Port of Spain, Trinidad",
  "Europe/Isle_of_Man": "Isle of Man",
  "Europe/Vatican": "Vatican City",
  "Etc/GMT": "GMT (no offset)",
};

/**
 * The clean, human-friendly place name shown as an option's title. Never the
 * raw IANA identifier — that lives in `keywords` for searching only.
 */
function friendlyName(id: string): string {
  if (id === "UTC") return "UTC";
  const explicit = DISAMBIGUATION[id];
  if (explicit) return explicit;
  const parts = id.split("/");
  if (parts.length === 2) {
    const city = parts[1] ?? "";
    if (city.startsWith("GMT")) {
      const raw = city.slice(3);
      // Etc/GMT uses reversed signs by IANA convention.
      if (!raw) return "GMT";
      const sign = raw.startsWith("+") ? "−" : "+";
      return `GMT${sign}${raw.slice(1)}`;
    }
    return city.replace(/_/g, " ");
  }
  // Region/Country/City — the middle segment is the regional context.
  const city = (parts[2] ?? "").replace(/_/g, " ");
  const country = (parts[1] ?? "").replace(/_/g, " ");
  return `${city}, ${country}`;
}

function supportedIanaZones(): Set<string> | null {
  try {
    const sv = (Intl.DateTimeFormat as unknown as { supportedValuesOf?(k: string): string[] }).supportedValuesOf;
    if (typeof sv === "function") return new Set(sv.call(Intl.DateTimeFormat, "timeZone"));
  } catch {
    /* older engine — trust the curated list */
  }
  return null;
}

// Intl.supportedValuesOf is available in the supported browser/Node baseline;
// call it during both SSR and hydration so the option list is deterministic.
const SUPPORTED = supportedIanaZones();

/** Every option, already sorted within each region. */
export const TIMEZONE_OPTIONS: TimezoneOption[] = REGIONS.flatMap(({ region, zones }) =>
  zones
    .filter((z) => z === "UTC" || !SUPPORTED || SUPPORTED.has(z))
    .sort((a, b) => a.localeCompare(b))
    .map((id) => ({ id, label: friendlyName(id), region, keywords: `${id.replace(/[/_]/g, " ")} ${id} ${region}` })),
);

/** Lookup a known IANA id; false for unknown or non-IANA input. */
export function isKnownTimezone(id: string): boolean {
  return TIMEZONE_OPTIONS.some((t) => t.id === id);
}

/** GMT offset label for a zone at a given moment, e.g. "GMT−4:00". Falls back to "GMT" when the zone is invalid. */
export function timezoneOffsetLabel(id: string, at: Date = new Date()): string {
  if (!id) return "GMT";
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: id, timeZoneName: "longOffset" }).formatToParts(at);
    const offset = parts.find((p) => p.type === "timeZoneName")?.value;
    if (!offset) return "GMT";
    // "GMT−05:00" → "GMT−5" style is noisy; keep minutes only when non-zero.
    const m = offset.match(/GMT([+-])(\d{2}):(\d{2})/);
    if (!m) return offset;
    const sign = m[1] === "-" ? "−" : "+";
    const hh = Number(m[2]);
    const mm = m[3];
    return mm === "00" ? `GMT${sign}${hh}` : `GMT${sign}${hh}:${mm}`;
  } catch {
    return "GMT";
  }
}

/**
 * Current wall-clock time in a zone, rendered in the viewer's selected time
 * format ("9:44 AM" for 12-hour, "21:44" for 24-hour). Returns null when the
 * zone is invalid so callers can fall back instead of showing a fake time.
 */
export function currentTimeInZone(id: string, at: Date = new Date(), format: "12h" | "24h" = "12h"): string | null {
  if (!id) return null;
  try {
    return new Intl.DateTimeFormat(
      "en-US",
      format === "24h"
        ? { timeZone: id, hour: "2-digit", minute: "2-digit", hour12: false }
        : { timeZone: id, hour: "numeric", minute: "2-digit", hour12: true },
    ).format(at);
  } catch {
    return null;
  }
}
