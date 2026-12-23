// Read-only view for the credit tracker, which runs on every bank's page. Card
// tokens stay behind: the result holds display text, amounts and dates only.
function readIssuerSavedCredits(bank, readValue) {
    const snapshot = readValue('card_offer_hub_amex_saved_credits_v1', null);
    if (snapshot === null) return null;
    if (snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.cards)) throw new Error('Unsupported saved credits');
    return snapshot.cards.map(card => {
        if (!card || typeof card.cardName !== 'string' || !(card.checkedAt > 0) || !Array.isArray(card.credits)) throw new Error('Invalid saved credit card');
        return { card: card.cardName, checkedAt: card.checkedAt, unrecognized: card.unrecognized || 0,
            credits: card.credits.map(credit => {
                const { id, name, total, remaining, symbol, start, end } = credit || {};
                const validText = [id, name, symbol, start, end].every(value => typeof value === 'string' && value);
                if (!validText || !(total > 0) || !(remaining >= 0)) throw new Error('Invalid saved credit');
                return { id, name, total, remaining, symbol, start, end };
            }) };
    });
}
