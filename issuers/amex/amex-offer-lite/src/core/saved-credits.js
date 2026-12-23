const SAVED_CREDITS_SCHEMA_VERSION = 1;

function readSavedCreditCards() {
    const snapshot = GM_getValue(SETTINGS.savedCreditsKey, null);
    if (snapshot === null) return [];
    if (snapshot.schemaVersion !== SAVED_CREDITS_SCHEMA_VERSION || !Array.isArray(snapshot.cards)) {
        throw new Error('Saved card credits have an unrecognized format and were not overwritten.');
    }
    return snapshot.cards;
}

// Save after every card, so a run that stops early keeps what it already read.
// Cards you no longer select are dropped: nothing would refresh them again.
function saveCardCredits(account, { credits, unrecognized }) {
    const selectedTokens = new Set(selectedAccounts().map(selected => selected.token));
    const otherCards = readSavedCreditCards().filter(card => card.accountToken !== account.token && selectedTokens.has(card.accountToken));
    try {
        GM_setValue(SETTINGS.savedCreditsKey, { schemaVersion: SAVED_CREDITS_SCHEMA_VERSION,
            cards: [...otherCards, { accountToken: account.token, cardName: account.cardName, checkedAt: Date.now(), unrecognized, credits }] });
    } catch {
        throw new Error('Could not save card credits; check Tampermonkey storage.');
    }
}
