// Airport -> IANA zone. Intl supplies date-specific offsets and DST rules;
// unknown airports never inherit the browser's timezone or a guessed offset.
const zones: Record<string, string> = {};
for (const code of 'MAD BCN VLC ALC AGP SVQ BIO GRO REU PMI IBZ MAH GRX XRY SDR SCQ VGO OVD LCG LEI RMU'.split(' ')) zones[code] = 'Europe/Madrid';
for (const code of 'LPA TFS TFN ACE FUE SPC VDE GMZ'.split(' ')) zones[code] = 'Atlantic/Canary';
for (const code of 'ATH SKG HER CHQ RHO CFU JTR JMK ZTH KGS KVA EFL'.split(' ')) zones[code] = 'Europe/Athens';
Object.assign(zones, { BUD: 'Europe/Budapest', MXP: 'Europe/Rome', BGY: 'Europe/Rome', FCO: 'Europe/Rome', DUB: 'Europe/Dublin', LTN: 'Europe/London', LHR: 'Europe/London', STN: 'Europe/London' });

export function airportTimeZone(airport: string | null): string | null {
  return zones[airport?.trim().toUpperCase() ?? ''] ?? null;
}

function zonedParts(value: Date, timeZone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(value).map(part => [part.type, part.value]));
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}:${values.second}` };
}

export function resolveFlightTime(value: string | null, airport: string | null): { utc: string | null; timeZone: string | null; reason: string | null } {
  const timeZone = airportTimeZone(airport);
  const fail = (reason: string) => ({ utc: null, timeZone, reason });
  if (!value) return fail('Time missing');
  const match = value.match(/^(20\d{2}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/);
  if (!match) return fail('Unsupported timestamp');
  const local = `${match[1]}T${match[2]}:${match[3] ?? '00'}`;
  const wall = new Date(`${local}Z`);
  if (Number.isNaN(wall.valueOf()) || wall.toISOString().slice(0, 19) !== local) return fail('Invalid date');
  if (match[5]) {
    const instant = new Date(value);
    return Number.isNaN(instant.valueOf()) ? fail('Invalid offset') : { utc: instant.toISOString(), timeZone, reason: null };
  }
  if (!timeZone) return fail('Airport timezone unknown; local time retained in notes');
  const offsets = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const instant = new Date(wall.valueOf() + hours * 3600000);
    const shown = zonedParts(instant, timeZone);
    offsets.add(Date.parse(`${shown.date}T${shown.time}Z`) - instant.valueOf());
  }
  const matches = [...offsets].map(offset => new Date(wall.valueOf() - offset)).filter(instant => {
    const shown = zonedParts(instant, timeZone);
    return `${shown.date}T${shown.time}` === local;
  });
  if (matches.length !== 1) return fail(matches.length ? 'Ambiguous daylight-saving time; review original email' : 'Nonexistent daylight-saving time; review original email');
  return { utc: new Date(matches[0].valueOf() + Number((match[4] ?? '').padEnd(3, '0'))).toISOString(), timeZone, reason: null };
}

export function flightDisplayParts(value: string | null, airport: string | null): { date: string; time: string } | null {
  if (!value || !airportTimeZone(airport)) return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.valueOf())) return null;
  const shown = zonedParts(instant, airportTimeZone(airport)!);
  return { date: shown.date, time: shown.time.slice(0, 5) };
}
