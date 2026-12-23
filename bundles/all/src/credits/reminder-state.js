// What you told the tracker: how much of a credit you used this period, and the
// day you hid the reminder. A mark belongs to one period end, so the next period
// starts unused again without any clean-up.
const HUB_CREDIT_REMINDERS_KEY = 'hub:credit-reminders';
function hubLoadReminderState() {
    const empty = { used: {}, hiddenOn: '' };
    try {
        const saved = GM_getValue(HUB_CREDIT_REMINDERS_KEY, null);
        if (saved === null) return { ...empty, error: '' };
        if (saved.schemaVersion !== 1 || !saved.used || typeof saved.used !== 'object' || typeof saved.hiddenOn !== 'string'
            || Object.values(saved.used).some(mark => !hubIsDate(mark?.end) || !(mark.amount >= 0))) throw new Error('Invalid reminder state');
        return { used: saved.used, hiddenOn: saved.hiddenOn, error: '' };
    } catch {
        return { ...empty, error: 'Your used marks could not be read. The saved data is unchanged, so credits may show as unused.' };
    }
}
function hubUpdateReminderState(today, update) {
    const { used, hiddenOn, error } = hubLoadReminderState();
    if (error) return error;
    const next = update({ used: { ...used }, hiddenOn });
    try {
        GM_setValue(HUB_CREDIT_REMINDERS_KEY, { schemaVersion: 1, hiddenOn: next.hiddenOn,
            used: Object.fromEntries(Object.entries(next.used).filter(([, mark]) => mark.end >= today)) });
        return '';
    } catch {
        return 'The change could not be saved. Check Tampermonkey storage.';
    }
}
function hubMarkCreditUsed(credit, amount, today) {
    return hubUpdateReminderState(today, state => {
        if (amount > 0) state.used[credit.key] = { end: credit.end, amount };
        else delete state.used[credit.key];
        return state;
    });
}
function hubHideCreditReminder(today) {
    return hubUpdateReminderState(today, state => ({ ...state, hiddenOn: today }));
}
