// A calendar file for reminders outside bank pages. Credits that end together
// share one all-day event a week before the deadline. Regular periods repeat, so
// one import keeps reminding you; the text therefore never states what is left.
const HUB_CALENDAR_LEAD_DAYS = 7;
const HUB_CALENDAR_FILE_NAME = 'card-credit-reminders.ics';
function hubCreditRepeatRule(start, end) {
    const next = hubAddDays(end, 1);
    const months = (Number(next.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(next.slice(5, 7)) - Number(start.slice(5, 7));
    if (next.slice(8) !== start.slice(8)) return '';
    if (months === 12) return 'FREQ=YEARLY';
    // Count from the end of the month: "-8" is a week before the last day.
    return start.endsWith('-01') && [1, 3, 6].includes(months) ? `FREQ=MONTHLY;INTERVAL=${months};BYMONTHDAY=-${HUB_CALENDAR_LEAD_DAYS + 1}` : '';
}
function hubCreditCalendarEvents(credits, today) {
    const groups = new Map();
    for (const credit of credits.filter(credit => credit.status !== 'ended')) {
        const repeat = hubCreditRepeatRule(credit.start, credit.end);
        if (!repeat && credit.status === 'used') continue;
        const key = `${credit.end}|${repeat}`;
        if (!groups.has(key)) groups.set(key, { end: credit.end, repeat, credits: [] });
        groups.get(key).credits.push(credit);
    }
    return [...groups.values()].map(group => {
        const reminder = hubAddDays(group.end, -HUB_CALENDAR_LEAD_DAYS);
        return { ...group, date: !group.repeat && reminder < today ? today : reminder };
    });
}
function hubCalendarText(value) {
    return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
}
// RFC 5545 limits a line to 75 bytes; continuation lines start with a space.
function hubFoldCalendarLine(line) {
    const lines = [''];
    let bytes = 0;
    for (const character of line) {
        const size = new TextEncoder().encode(character).length;
        if (bytes + size > 74) { lines.push(' '); bytes = 1; }
        lines[lines.length - 1] += character;
        bytes += size;
    }
    return lines.join('\r\n');
}
// A repeating event is identified by its rhythm, not by the current period, so
// importing again next month updates it instead of adding a second one.
function hubCreditEventId({ end, repeat }) {
    if (!repeat) return `card-offer-hub-credits-${end}`;
    if (repeat === 'FREQ=YEARLY') return `card-offer-hub-credits-yearly-${end.slice(5)}`;
    const interval = Number(/INTERVAL=(\d+)/.exec(repeat)[1]);
    return `card-offer-hub-credits-every-${interval}-months-${Number(end.slice(5, 7)) % interval}`;
}
function hubBuildCreditCalendar(credits, now = new Date()) {
    const compactDate = date => date.replaceAll('-', '');
    const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
    const events = hubCreditCalendarEvents(credits, hubToday(now)).flatMap(event => [
        'BEGIN:VEVENT',
        `UID:${hubCreditEventId(event)}`,
        `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compactDate(event.date)}`, `DTEND;VALUE=DATE:${compactDate(hubAddDays(event.date, 1))}`,
        ...(event.repeat ? [`RRULE:${event.repeat}`] : []),
        `SUMMARY:${hubCalendarText(event.repeat ? 'Card credits expire in 7 days' : `Card credits expire ${hubShortDate(event.end, event.date)}`)}`,
        `DESCRIPTION:${hubCalendarText(event.credits.map(credit => `${hubMoney(credit.total, credit.symbol)} ${credit.name} (${credit.card})`).join('\n'))}`,
        'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Card credits expire soon', 'TRIGGER;RELATED=START:PT9H', 'END:VALARM',
        'END:VEVENT'
    ]);
    if (!events.length) return '';
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Card Offer Hub//Card credits//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR', '']
        .map(hubFoldCalendarLine).join('\r\n');
}
