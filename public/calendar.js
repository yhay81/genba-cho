const maximumCalendarEvents = 500;

/**
 * @typedef {object} CalendarEvent
 * @property {string} [endAt]
 * @property {string} id
 * @property {string} [sourceUrl]
 * @property {string} startAt
 * @property {string} title
 * @property {string} [venue]
 */

/** @param {number} value */
const pad = (value) => String(value).padStart(2, "0");

/** @param {string} value */
export const escapeIcsText = (value) =>
  String(value)
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");

/** @param {string} value */
const unescapeIcsText = (value) => {
  let output = "";
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] !== "\\") {
      output += value[index];
      continue;
    }
    index += 1;
    const next = value[index] ?? "";
    output += next.toLowerCase() === "n" ? "\n" : next;
  }
  return output;
};

/** @param {string | Date} value */
export const formatIcsDate = (value) => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(
    date.getUTCHours(),
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
};

/** @param {Date} date */
const toLocalInput = (date) => {
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
};

/**
 * @param {string} value
 * @param {string} parameters
 */
const parseIcsDate = (value, parameters) => {
  const clean = value.trim();
  const dateOnly = parameters.toUpperCase().includes("VALUE=DATE") || /^\d{8}$/.test(clean);
  if (dateOnly && /^\d{8}$/.test(clean)) {
    const year = Number(clean.slice(0, 4));
    const month = Number(clean.slice(4, 6));
    const day = Number(clean.slice(6, 8));
    const date = new Date(year, month - 1, day, 12, 0);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return "";
    }
    return toLocalInput(date);
  }
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!match) return "";
  const [, y, m, d, h, minute, second, zulu] = match;
  const parts = [y, m, d, h, minute, second].map(Number);
  const date = zulu
    ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]))
    : new Date(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]);
  return toLocalInput(date);
};

/** @param {string} line */
const foldLine = (line) => {
  /** @type {string[]} */
  const chunks = [];
  let current = "";
  let bytes = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).byteLength;
    if (bytes + size > 73 && current) {
      chunks.push(current);
      current = character;
      bytes = size;
    } else {
      current += character;
      bytes += size;
    }
  }
  chunks.push(current);
  return chunks.join("\r\n ");
};

/**
 * @param {CalendarEvent[]} events
 * @param {Date} generatedAt
 */
export const buildCalendar = (events, generatedAt = new Date()) => {
  const stamp = formatIcsDate(generatedAt);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//yhay81//Genba Cho//JA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:現場帖",
  ];
  for (const event of events.slice(0, maximumCalendarEvents)) {
    const start = formatIcsDate(event.startAt);
    if (!start || !event.title) continue;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeIcsText(`${event.id}@genba-cho.yhay81.com`)}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${start}`);
    const end = event.endAt ? formatIcsDate(event.endAt) : "";
    if (end) lines.push(`DTEND:${end}`);
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
    if (event.venue) lines.push(`LOCATION:${escapeIcsText(event.venue)}`);
    if (event.sourceUrl) lines.push(`URL:${escapeIcsText(event.sourceUrl)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
};

/** @param {string} text */
const unfoldLines = (text) => {
  const source = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
  /** @type {string[]} */
  const lines = [];
  for (const line of source) {
    if (/^[ \t]/.test(line) && lines.length) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
};

/** @param {string} line */
const parseProperty = (line) => {
  let escaped = false;
  let separator = -1;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === ":" && !escaped) {
      separator = index;
      break;
    }
    escaped = character === "\\" && !escaped;
    if (character !== "\\") escaped = false;
  }
  if (separator < 1) return null;
  const descriptor = line.slice(0, separator);
  const split = descriptor.indexOf(";");
  return {
    name: (split < 0 ? descriptor : descriptor.slice(0, split)).toUpperCase(),
    parameters: split < 0 ? "" : descriptor.slice(split + 1),
    value: line.slice(separator + 1),
  };
};

/**
 * @param {string} text
 * @returns {CalendarEvent[]}
 */
export const parseCalendar = (text) => {
  if (typeof text !== "string" || text.length > 2_000_000) {
    throw new Error("calendar_too_large");
  }
  /** @type {CalendarEvent[]} */
  const output = [];
  /** @type {CalendarEvent | null} */
  let current = null;
  for (const rawLine of unfoldLines(text)) {
    const line = rawLine.trimEnd();
    if (line.toUpperCase() === "BEGIN:VEVENT") {
      current = { id: "", startAt: "", title: "" };
      continue;
    }
    if (line.toUpperCase() === "END:VEVENT") {
      if (current?.title && current.startAt) output.push(current);
      current = null;
      if (output.length >= maximumCalendarEvents) break;
      continue;
    }
    if (!current) continue;
    const property = parseProperty(line);
    if (!property) continue;
    const value = unescapeIcsText(property.value).trim();
    if (property.name === "SUMMARY") current.title = value.slice(0, 180);
    if (property.name === "LOCATION") current.venue = value.slice(0, 160);
    if (property.name === "URL" && /^https?:\/\//i.test(value)) {
      current.sourceUrl = value.slice(0, 500);
    }
    if (property.name === "DTSTART") {
      current.startAt = parseIcsDate(value, property.parameters);
    }
    if (property.name === "DTEND") {
      current.endAt = parseIcsDate(value, property.parameters);
    }
  }
  return output;
};
