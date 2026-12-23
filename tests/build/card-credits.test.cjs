const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');

const AMEX_KEY = 'issuer:amex-offer-lite:card_offer_hub_amex_saved_credits_v1';
const TODAY = '2026-12-23';
function harness(entries = {}, options = {}) {
    const storage = new Map(Object.entries(entries));
    const source = readFileSync(resolve(__dirname, '../../dist/card-offer-hub-all.user.js'), 'utf8');
    const context = { TextEncoder, GM_getValue: (key, fallback) => structuredClone(storage.get(key) ?? fallback),
        GM_setValue: (key, value) => { if (options.failWrite) throw new Error('No storage'); storage.set(key, structuredClone(value)); } };
    runInNewContext(source.slice(0, source.indexOf('// --- Issuer dispatches ---')) + `globalThis.probe = { hubToday, hubCreditPeriod, hubReminderDays, hubReadCredits,
        hubSaveManualCredit, hubDeleteManualCredit, hubMarkCreditUsed, hubHideCreditReminder, hubCreditReminderText, hubBuildCreditCalendar, hubMoney };})();`, context);
    return { ...context.probe, storage };
}
const plain = value => JSON.parse(JSON.stringify(value));
const manual = (overrides = {}) => ({ id: 'one', card: 'Strata Elite', name: 'Dining', amount: 15, resets: 'month', renewsOn: '', ...overrides });
const manualStore = (...credits) => ({ 'hub:manual-credits': { schemaVersion: 1, credits } });
const amexStore = (...credits) => ({ [AMEX_KEY]: { schemaVersion: 1, cards: [{ accountToken: 'secret-token', cardName: 'Gold · 1001', checkedAt: 1, unrecognized: 0,
    credits: credits.map(credit => ({ id: 'dining', name: 'Dining Credit', total: 10, remaining: 10, symbol: '$', start: '2026-12-01', end: '2026-12-31', ...credit })) }] } });
const statuses = saved => saved.credits.map(credit => [credit.name, credit.status, credit.remaining]);

test('periods follow the calendar or the card renewal date', () => {
    const { hubCreditPeriod, hubToday } = harness();
    const period = (resets, today, renewsOn) => Object.values(hubCreditPeriod(resets, renewsOn, today)).join(' ');
    assert.equal(period('month', '2028-02-10'), '2028-02-01 2028-02-29');
    assert.equal(period('quarter', '2026-11-30'), '2026-10-01 2026-12-31');
    assert.equal(period('half', '2026-06-30'), '2026-01-01 2026-06-30');
    assert.equal(period('year', '2026-12-31'), '2026-01-01 2026-12-31');
    assert.equal(period('card-year', '2026-03-14', '03-15'), '2025-03-15 2026-03-14');
    assert.equal(period('card-year', '2026-03-15', '03-15'), '2026-03-15 2027-03-14');
    assert.equal(period('card-year', '2027-02-27', '02-29'), '2026-02-28 2027-02-27');
    assert.equal(hubToday(new Date(2026, 0, 5, 23, 59)), '2026-01-05', 'the day is local, not UTC');
});

test('the reminder window is a third of the period, at most 30 days', () => {
    const { hubReminderDays } = harness();
    assert.equal(hubReminderDays('2026-12-01', '2026-12-31'), 11);
    assert.equal(hubReminderDays('2026-10-01', '2026-12-31'), 30);
    assert.equal(hubReminderDays('2026-01-01', '2026-12-31'), 30);
    const status = today => harness(manualStore(manual())).hubReadCredits(today).credits[0].status;
    assert.deepEqual([status('2026-12-19'), status('2026-12-20'), status('2026-12-31'), status('2027-01-01')], ['later', 'soon', 'soon', 'later']);
});

test('bank and manual credits share one list without account tokens', () => {
    const h = harness({ ...amexStore({}, { id: 'old', name: 'Old', start: '2026-11-01', end: '2026-11-30' }, { id: 'done', name: 'Done', remaining: 0 }), ...manualStore(manual()) });
    const saved = h.hubReadCredits(TODAY);
    assert.deepEqual(statuses(saved).sort(), [['Dining Credit', 'soon', 10], ['Dining', 'soon', 15], ['Done', 'used', 0], ['Old', 'ended', 10]]);
    assert.doesNotMatch(JSON.stringify(saved), /secret-token/);
    assert.deepEqual(plain(saved.errors), []);
});

test('used marks cover full and partial use, can be undone and end with the period', () => {
    const h = harness({ ...amexStore({}), ...manualStore(manual({ amount: 100 })) });
    const find = (name, today = TODAY) => h.hubReadCredits(today).credits.find(credit => credit.name === name);
    assert.equal(h.hubMarkCreditUsed(find('Dining'), 40, TODAY), '');
    assert.deepEqual([find('Dining').remaining, find('Dining').status], [60, 'soon']);
    assert.equal(h.hubMarkCreditUsed(find('Dining Credit'), 10, TODAY), '');
    assert.equal(find('Dining Credit').status, 'used');
    assert.equal(find('Dining', '2027-01-25').remaining, 100, 'the next period starts unused');
    assert.equal(h.hubMarkCreditUsed(find('Dining Credit'), 0, TODAY), '');
    assert.equal(find('Dining Credit').status, 'soon');
    h.hubHideCreditReminder('2027-01-25');
    assert.deepEqual(plain(h.storage.get('hub:credit-reminders')), { schemaVersion: 1, hiddenOn: '2027-01-25', used: {} }, 'old marks are cleaned up on the next save');
    assert.equal(h.hubReadCredits('2027-01-25').hiddenToday, true);
    assert.equal(h.hubReadCredits('2027-01-26').hiddenToday, false);
});

test('manual credits can be added, edited and deleted; bad data is preserved and reported', () => {
    const h = harness();
    assert.equal(h.hubSaveManualCredit(manual()), '');
    assert.equal(h.hubSaveManualCredit(manual({ id: 'two', name: 'Travel' })), '');
    assert.equal(h.hubSaveManualCredit(manual({ amount: 20 })), '');
    assert.deepEqual(h.storage.get('hub:manual-credits').credits.map(credit => [credit.id, credit.amount]), [['one', 20], ['two', 15]]);
    assert.equal(h.hubDeleteManualCredit('one'), '');
    assert.equal(h.storage.get('hub:manual-credits').credits.length, 1);
    for (const broken of [{ schemaVersion: 9 }, { schemaVersion: 1, credits: [manual({ amount: -1 })] }, { schemaVersion: 1, credits: [manual({ resets: 'card-year' })] }]) {
        const damaged = harness({ ...amexStore({}), 'hub:manual-credits': broken });
        const saved = damaged.hubReadCredits(TODAY);
        assert.equal(saved.credits.length, 1, 'other credits still show');
        assert.match(saved.errors.join(), /could not be read/);
        assert.match(damaged.hubSaveManualCredit(manual()), /could not be read/);
        assert.deepEqual(damaged.storage.get('hub:manual-credits'), broken);
    }
    assert.match(harness({}, { failWrite: true }).hubSaveManualCredit(manual()), /could not be saved/);
});

test('damaged Amex credits or marks are reported and left unchanged', () => {
    const h = harness({ [AMEX_KEY]: { schemaVersion: 2 }, 'hub:credit-reminders': { schemaVersion: 1, used: { x: {} }, hiddenOn: '' }, ...manualStore(manual()) });
    const before = structuredClone(h.storage), saved = h.hubReadCredits(TODAY);
    assert.equal(saved.credits.length, 1);
    assert.equal(saved.errors.length, 2);
    assert.match(h.hubHideCreditReminder(TODAY), /could not be read/);
    assert.deepEqual(h.storage, before);
});

test('the reminder names the first deadline, then the rest; ended credits ask for a check on their own bank only', () => {
    const text = (entries, today = TODAY, bank = 'citi-offer-lite') => { const h = harness(entries); return h.hubCreditReminderText(h.hubReadCredits(today).credits, today, bank); };
    assert.equal(text({}), '');
    assert.equal(text(manualStore(manual())), '$15 in credits ends Dec 31 · 8 days left');
    assert.equal(text(manualStore(manual()), '2026-12-31'), '$15 in credits ends Dec 31 · last day');
    const cardYear = manual({ id: 'two', name: 'Travel', amount: 299.5, resets: 'card-year', renewsOn: '01-10' });
    assert.equal(text(manualStore(manual(), cardYear)), '$15 in credits ends Dec 31 · 8 days left · $299.50 more soon');
    assert.equal(text(amexStore({}), '2027-01-02'), '');
    assert.equal(text(amexStore({}), '2027-01-02', 'amex-offer-lite'), '1 credit has a new period · check again');
});

test('the calendar repeats regular periods, folds long lines and escapes text', () => {
    const h = harness(manualStore(manual({ name: 'Dining; "best", yes 🍜'.padEnd(80, '長') }), manual({ id: 'q', name: 'Quarter', resets: 'quarter' }),
        manual({ id: 'y', name: 'Travel', amount: 300, resets: 'card-year', renewsOn: '03-15' })));
    const calendar = (today, now) => h.hubBuildCreditCalendar(h.hubReadCredits(today).credits, now);
    const december = calendar(TODAY, new Date(2026, 11, 23, 12));
    assert.equal(december.match(/BEGIN:VEVENT/g).length, 3);
    assert.match(december, /DTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261225\r\nRRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-8\r\n/);
    assert.match(december, /RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=-8/);
    assert.match(december, /DTSTART;VALUE=DATE:20270307\r\nDTEND;VALUE=DATE:20270308\r\nRRULE:FREQ=YEARLY/);
    assert.ok(december.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
    assert.ok(december.replaceAll('\r\n ', '').includes('$15 Dining\\; "best"\\, yes 🍜'));
    const identifiers = text => text.match(/UID:.+/g).sort();
    assert.deepEqual(identifiers(calendar('2027-01-10', new Date(2027, 0, 10, 12))), identifiers(december), 'importing again later updates the same events');
    assert.equal(harness().hubBuildCreditCalendar([]), '');
});

test('amounts read like prices', () => {
    const { hubMoney } = harness();
    assert.deepEqual([hubMoney(15), hubMoney(1200), hubMoney(179.5), hubMoney(0.1 + 0.2), hubMoney(20, '€')], ['$15', '$1,200', '$179.50', '$0.30', '€20']);
});
