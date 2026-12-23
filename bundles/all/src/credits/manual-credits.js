// Credits you type in, for banks whose credits cannot be read. Only the rule is
// saved; the current period is worked out from today's date.
const HUB_MANUAL_CREDITS_KEY = 'hub:manual-credits';
function hubIsManualCredit(credit) {
    return Boolean(credit) && [credit.id, credit.card, credit.name].every(value => typeof value === 'string' && value.trim())
        && Number.isFinite(credit.amount) && credit.amount > 0 && Object.hasOwn(HUB_CREDIT_RESETS, credit.resets)
        && (credit.resets !== 'card-year' || hubIsDate(`2024-${credit.renewsOn}`));
}
function hubLoadManualCredits() {
    try {
        const saved = GM_getValue(HUB_MANUAL_CREDITS_KEY, null);
        if (saved === null) return { credits: [], error: '' };
        if (saved.schemaVersion !== 1 || !Array.isArray(saved.credits) || !saved.credits.every(hubIsManualCredit)) throw new Error('Invalid manual credits');
        return { credits: saved.credits, error: '' };
    } catch {
        return { credits: [], error: 'The credits you added could not be read. The saved data is unchanged, and adding or editing is off.' };
    }
}
// Always starts from what is stored now, so another open tab is not overwritten.
function hubUpdateManualCredits(update) {
    const { credits, error } = hubLoadManualCredits();
    if (error) return error;
    try {
        GM_setValue(HUB_MANUAL_CREDITS_KEY, { schemaVersion: 1, credits: update(credits) });
        return '';
    } catch {
        return 'The credit could not be saved. Check Tampermonkey storage.';
    }
}
function hubSaveManualCredit(credit) {
    return hubUpdateManualCredits(credits => credits.some(saved => saved.id === credit.id)
        ? credits.map(saved => saved.id === credit.id ? credit : saved) : [...credits, credit]);
}
function hubDeleteManualCredit(id) {
    return hubUpdateManualCredits(credits => credits.filter(credit => credit.id !== id));
}
