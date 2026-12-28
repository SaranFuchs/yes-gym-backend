export function validZone(zone) {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return typeof zone === 'string' && zone.length <= 100 }
  catch { return false }
}
export function localDate(zone, now = new Date()) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(x => [x.type,x.value]))
  return values.year + '-' + values.month + '-' + values.day
}
export function validDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const d = new Date(text + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === text
}
export function addDays(date, count) {
  if (!validDate(date)) throw new Error('Invalid date')
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + count)
  return d.toISOString().slice(0, 10)
}
