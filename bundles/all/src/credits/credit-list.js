// One list from two sources: credits read at a bank and credits you typed in.
// Everything comes from saved data; nothing here sends a request.
function hubCreditStatus(credit, today) {
    if (credit.end < today) return 'ended';
    if (credit.remaining <= 0) return 'used';
    return hubDaysBetween(today, credit.end) <= hubReminderDays(credit.start, credit.end) ? 'soon' : 'later';
}
function hubReadBankCredits(bank, usedMarks) {
    const cards = bank.readSavedCredits(bank, (key, fallback) => GM_getValue(`issuer:${bank.id}:${key}`, fallback)) || [];
    return cards.flatMap(card => card.credits.map(credit => {
        const key = `${bank.id}:${card.card}:${credit.id}`;
        // The bank can post a credit days after the purchase, so your mark wins.
        const markedUsed = usedMarks[key]?.end === credit.end;
        return { key, bank, card: card.card, checkedAt: card.checkedAt, name: credit.name, symbol: credit.symbol, total: credit.total,
            remaining: markedUsed ? 0 : credit.remaining, start: credit.start, end: credit.end, markedUsed };
    }));
}
function hubReadManualCredit(manual, usedMarks, today) {
    const key = `manual:${manual.id}`, period = hubCreditPeriod(manual.resets, manual.renewsOn, today);
    const used = usedMarks[key]?.end === period.end ? usedMarks[key].amount : 0;
    return { key, manual, card: manual.card, name: manual.name, symbol: '$', total: manual.amount, usedAmount: used,
        remaining: Math.max(0, manual.amount - used), ...period, markedUsed: used > 0 };
}
function hubReadCredits(today = hubToday()) {
    const manual = hubLoadManualCredits(), reminders = hubLoadReminderState();
    const errors = [manual.error, reminders.error].filter(Boolean);
    const credits = manual.credits.map(credit => hubReadManualCredit(credit, reminders.used, today));
    for (const bank of HUB_BANKS.filter(bank => bank.readSavedCredits)) {
        try { credits.push(...hubReadBankCredits(bank, reminders.used)); }
        catch { errors.push(`Saved ${bank.label} credits could not be read. The saved data is unchanged; check them again.`); }
    }
    return {
        errors, hiddenToday: reminders.hiddenOn === today,
        credits: credits.map(credit => ({ ...credit, status: hubCreditStatus(credit, today), daysLeft: hubDaysBetween(today, credit.end) }))
            .sort((left, right) => left.end.localeCompare(right.end) || left.card.localeCompare(right.card) || left.name.localeCompare(right.name))
    };
}
function hubMoney(amount, symbol = '$') {
    return symbol + amount.toLocaleString('en-US', Number.isInteger(Math.round(amount * 100) / 100) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
// "$115", or "$100 + €20" when credits use different currencies.
function hubUnusedTotal(credits) {
    const totals = new Map();
    for (const credit of credits) totals.set(credit.symbol, (totals.get(credit.symbol) || 0) + credit.remaining);
    return [...totals].map(([symbol, amount]) => hubMoney(amount, symbol)).join(' + ');
}
