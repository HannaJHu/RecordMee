// One interview as a calendar event: an .ics file (Outlook, Windows Calendar, Apple Calendar) and a Google Calendar link.
// iv.when is the local date and time you picked, like "2026-12-04T14:00". Events last 45 minutes.
const utc = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20261204T220000Z
const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

function calendarEvent(iv, stages = {}, minutes = 45) {
  const start = new Date(iv.when); const end = new Date(+start + minutes * 60000);
  const title = `${iv.company} interview${stages[iv.stage] ? ` (${stages[iv.stage]})` : ''}`;
  const details = [iv.role && `Role: ${iv.role}`, iv.interviewer && `With: ${iv.interviewer}`, 'Prep in RecordMee. Click "This call is happening now" before it starts.'].filter(Boolean).join('\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RecordMee//Interviews//EN', 'BEGIN:VEVENT',
    `UID:${iv.id}-${utc(start)}@recordmee`, `DTSTAMP:${utc(new Date())}`, `DTSTART:${utc(start)}`, `DTEND:${utc(end)}`,
    `SUMMARY:${icsText(title)}`, `DESCRIPTION:${icsText(details)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const googleUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${utc(start)}/${utc(end)}&details=${encodeURIComponent(details)}`;
  return { title, start, end, ics, googleUrl };
}

module.exports = { calendarEvent };
