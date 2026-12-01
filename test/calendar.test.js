const test = require('node:test');
const assert = require('node:assert');
const { calendarEvent } = require('../src/main/calendar');

test('an interview becomes a 45 minute calendar event with a reminder', () => {
  const ev = calendarEvent({ id: 'iv1', company: 'ASP', role: 'EE Intern', stage: 'recruiter', interviewer: 'Whitney Johnson, Recruiter', when: '2026-12-04T14:00' }, { recruiter: 'Recruiter screen' });
  assert.equal(ev.title, 'ASP interview (Recruiter screen)');
  assert.equal(+ev.end - +ev.start, 45 * 60000);
  assert.match(ev.ics, /BEGIN:VEVENT[\s\S]*DTSTART:\d{8}T\d{6}Z[\s\S]*TRIGGER:-PT30M/);
  assert.match(ev.ics, /Whitney Johnson\\, Recruiter/); // commas escaped
  assert.match(ev.googleUrl, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=ASP%20interview/);
});
