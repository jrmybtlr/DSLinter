import { Faker, base, en } from "@faker-js/faker";

/**
 * Realistic sample values for generated preview props. The prop's type decides the shape; its
 * name picks a generator (a person for `author`, an email for `email`). Each value is seeded from
 * the prop name and row, so previews and snapshots are identical on every run and machine.
 * Images are inline SVGs, so nothing depends on the network.
 */
const faker = new Faker({ locale: [en, base] });

/** Fixed so snapshots and previews stay stable between runs. */
export const SAMPLE_EPOCH = Date.UTC(2025, 5, 2, 9);

function seedFor(key, index) {
  let hash = 2166136261;
  for (const char of `${key}:${index}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function seeded(key, index, generate) {
  faker.seed(seedFor(key, index));
  return generate(faker);
}

const words = (key) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .toLowerCase()
    .trim();

const PALETTE = ["#2563eb", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#0891b2"];

/** A neutral inline placeholder image; avatars are square, everything else landscape. */
export function sampleImage(key, index = 0) {
  const square = /avatar|profile|photo|logo|icon|thumb/i.test(key);
  const [width, height] = square ? [96, 96] : [640, 400];
  const color = PALETTE[seedFor(key, index) % PALETTE.length];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="${color}" fill-opacity="0.18"/>` +
    `<circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 5}" fill="${color}" fill-opacity="0.45"/>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** [name pattern, generator] in priority order; the first match wins. */
const STRING_RULES = [
  [/e-?mail/i, (f) => f.internet.email({ provider: "example.test" }).toLowerCase()],
  [
    /^(src|image|img|avatar|photo|picture|thumbnail|thumb|logo|cover|banner|poster)$|(?:image|img|avatar|photo|picture|thumbnail|logo|cover|banner|poster)(?:url|src|uri)?$/i,
    null,
  ],
  [/^(to|path|route|pathname)$/i, (f) => `/${f.word.noun().toLowerCase()}`],
  [/url|href|link|website|uri/i, () => "#"],
  [/uuid|guid/i, (f) => f.string.uuid()],
  [/slug/i, (f) => f.word.words(3).toLowerCase().replace(/\W+/g, "-")],
  [/^id$|Id$|ID$/, (_, key, index) => `example-${index + 1}`],
  [/colou?r/i, (_, key, index) => PALETTE[index % PALETTE.length]],
  [/currency/i, () => "USD"],
  [/locale|lang(uage)?$/i, () => "en-US"],
  [/phone|mobile|tel$/i, (f) => f.phone.number({ style: "national" })],
  [/user(name)?$|handle|login/i, (f) => f.internet.username().toLowerCase()],
  [/first_?name/i, (f) => f.person.firstName()],
  [/last_?name|surname/i, (f) => f.person.lastName()],
  [/initials/i, (f) => f.person.firstName()[0] + f.person.lastName()[0]],
  [
    /(full_?|display_?|author|owner|assignee|customer|contact|person|member|sender|recipient)name$|^(name|author|owner|assignee|customer|sender|recipient)$/i,
    (f) => f.person.fullName(),
  ],
  [/job|role|position|occupation/i, (f) => f.person.jobTitle()],
  [/company|organi[sz]ation|^org$|employer|team(name)?$/i, (f) => f.company.name()],
  [/product|item_?name/i, (f) => f.commerce.productName()],
  [/category|department|tag$/i, (f) => f.commerce.department()],
  [/street|address(line)?1?$/i, (f) => f.location.streetAddress()],
  [/city|town/i, (f) => f.location.city()],
  [/country/i, (f) => f.location.country()],
  [/state|province|region/i, (f) => f.location.state()],
  [/zip|postal|postcode/i, (f) => f.location.zipCode()],
  [/^(title|heading|headline|subject)$|title$|heading$/i, (f) => f.company.catchPhrase()],
  // Consecutive rows step through the list, so labels in a list never repeat.
  [
    /^(label|caption|cta|action)$|label$/i,
    (f, key, index) => {
      const labels = f.definitions.commerce.department;
      return labels[(seedFor(key, 0) + index) % labels.length];
    },
  ],
  [
    /description|summary|subtitle|excerpt|message|body|content|bio|note|comment|detail|text$/i,
    (f) => f.hacker.phrase(),
  ],
];

export function sampleString(key, index = 0) {
  if (/date|time|At$|timestamp|day$/i.test(key) && !/update|runtime/i.test(key)) {
    // Local ISO without a zone so `slice(11, 13)` style parsing and `new Date()` both work.
    const iso = new Date(SAMPLE_EPOCH + index * 3_600_000).toISOString().slice(0, 19);
    return /date|day$/i.test(key) && !/time/i.test(key) ? iso.slice(0, 10) : iso;
  }
  for (const [pattern, generate] of STRING_RULES) {
    if (!pattern.test(key)) continue;
    if (!generate) return sampleImage(key, index);
    return seeded(key, index, (f) => generate(f, key, index));
  }
  // Names with no recognisable meaning keep a labelled placeholder, which reads as intended.
  return `Example ${words(key)}${index ? ` ${index + 1}` : ""}`;
}

export function sampleNumber(key, index = 0) {
  if (/temp/i.test(key)) return 18 + index;
  if (/chance|percent|pct|probability|ratio/i.test(key)) return Math.min(100, 30 + index * 20);
  // A progress value of 0 renders an empty track; pick a visible midpoint.
  if (/progress|^value$|completion/i.test(key)) return Math.min(100, 60 + index * 10);
  if (/^lat/i.test(key)) return 51.5;
  if (/^(lon|lng)/i.test(key)) return -0.12;
  if (/year/i.test(key)) return 2025;
  if (/hour/i.test(key)) return 9 + index;
  if (/rating|stars|score/i.test(key)) return [4, 5, 3][index % 3];
  if (/price|amount|cost|total|balance|salary|revenue/i.test(key))
    return seeded(key, index, (f) => Number(f.commerce.price({ min: 5, max: 500 })));
  if (/^code$|Code$/.test(key)) return 0;
  if (/count|quantity|qty/i.test(key))
    return seeded(key, index, (f) => f.number.int({ min: 2, max: 48 }));
  return index + 1;
}

export function sampleDate(index = 0) {
  return { $dslinter: "date", value: new Date(SAMPLE_EPOCH + index * 86_400_000).toISOString() };
}
