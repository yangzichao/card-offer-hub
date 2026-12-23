// Synthetic trackers in the shape public projects describe; no real account data.
function creditTracker(identifier, { benefitName = `Credit ${identifier}`, category = 'usage', total = '100.00', used = '0.00',
    remaining = String((Number(total) - Number(used)).toFixed(2)), unit = 'MONETARY', start = '2026-12-01', end = '2026-12-31', ...overrides } = {}) {
    return { benefitId: identifier, sorBenefitId: `sor-${identifier}`, benefitName, category, status: 'IN_PROGRESS', trackerDuration: 'Monthly',
        periodStartDate: start, periodEndDate: end,
        tracker: { targetAmount: total, spentAmount: used, remainingAmount: remaining, targetUnit: unit, targetCurrency: 'USD', targetCurrencySymbol: '$' }, ...overrides };
}
module.exports = { creditTracker };
