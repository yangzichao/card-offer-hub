// Credit dates are plain calendar days ("2026-12-31"), never times, so a time
// zone or daylight saving change cannot move a deadline.
const HUB_CREDIT_MONTHS = Object.freeze({ month: 1, quarter: 3, half: 6, year: 12 });
const HUB_CREDIT_RESETS = Object.freeze({ month: 'Every month', quarter: 'Every quarter', half: 'Every half-year', year: 'Every calendar year', 'card-year': 'Every card year' });
function hubToday(now = new Date()) {
    return hubDateText(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
function hubDateText(year, month, day) {
    return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}
function hubIsDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
        && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
function hubDaysBetween(from, to) {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}
function hubAddDays(date, days) {
    return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
function hubAnniversary(year, renewsOn) {
    const [month, day] = renewsOn.split('-').map(Number);
    // February 29 renews on February 28 in a common year.
    return hubDateText(year, month, Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate()));
}
// The period that contains today. "renewsOn" (MM-DD) is only used by card years.
function hubCreditPeriod(resets, renewsOn, today) {
    const [year, month] = today.split('-').map(Number);
    if (resets === 'card-year') {
        const startYear = hubAnniversary(year, renewsOn) <= today ? year : year - 1;
        return { start: hubAnniversary(startYear, renewsOn), end: hubAddDays(hubAnniversary(startYear + 1, renewsOn), -1) };
    }
    const length = HUB_CREDIT_MONTHS[resets];
    const firstMonth = Math.floor((month - 1) / length) * length + 1;
    return { start: hubDateText(year, firstMonth, 1), end: hubDateText(year, firstMonth + length, 0) };
}
// Remind for the last third of a period, at most 30 days: about 10 days for a
// monthly credit, 30 for quarterly and longer ones.
function hubReminderDays(start, end) {
    return Math.min(30, Math.ceil((hubDaysBetween(start, end) + 1) / 3));
}
function hubShortDate(date, today) {
    const sameYear = date.slice(0, 4) === today.slice(0, 4);
    return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(sameYear ? {} : { year: 'numeric' }) });
}
function hubDaysLeftText(days) {
    return days === 0 ? 'last day' : `${days} ${days === 1 ? 'day' : 'days'} left`;
}
