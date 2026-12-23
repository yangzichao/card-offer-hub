function accountOfferCounts(accountToken) {
    const offers = state.offersByAccount.get(accountToken);
    if (!offers) return null;
    return {
        total: offers.length,
        eligible: offers.filter((offer) => offer.status === 'ELIGIBLE').length,
        enrolled: offers.filter((offer) => offer.status === 'ENROLLED').length,
        complete: state.scanReports.get(accountToken)?.startsWith('Complete') || false
    };
}

function offerGroupCounts(accounts) {
    const eligible = accounts.filter(({ offer }) => offer.status === 'ELIGIBLE');
    const enrolled = accounts.filter(({ offer }) => offer.status === 'ENROLLED');
    return {
        eligibleCards: new Set(eligible.map(({ account }) => account.token)).size,
        enrolledCards: new Set(enrolled.map(({ account }) => account.token)).size,
        seenCards: new Set(accounts.map(({ account }) => account.token)).size,
        addable: eligible.filter(({ account, offer }) => offer.enrollable
            && state.scanReports.get(account.token)?.startsWith('Complete')).length
    };
}

// The tabs already count offers. This line speaks up only when some selected
// cards have no complete scan, because those counts can still grow.
function scanCoverageSummary() {
    const accounts = selectedAccounts();
    const completeCards = accounts.filter((account) => state.scanReports.get(account.token)?.startsWith('Complete')).length;
    return !state.offersByAccount.size || completeCards === accounts.length ? ''
        : `${completeCards} of ${accounts.length} cards fully scanned — counts so far.`;
}
