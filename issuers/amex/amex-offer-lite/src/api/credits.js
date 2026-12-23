// Statement-credit trackers for one card: what each credit is worth this period,
// how much is used and when the period ends. The contract comes from public
// projects that read it, not from a capture of our own; see docs/credit-tracking.md.
const CREDIT_TRACKERS_ENDPOINT = 'ReadBestLoyaltyBenefitsTrackers.v1';
// Only these two headers are known to work here. The extra Offers headers could
// fail the CORS preflight, which would look exactly like a rate limit.
const CREDIT_TRACKERS_HEADERS = Object.freeze({ Accept: '*/*' });
// Spend-to-unlock goals and lounge visits are not money that expires.
const IGNORED_TRACKER_CATEGORIES = Object.freeze(['spend', 'access']);

function creditAmount(value) {
    const text = String(value ?? '').trim().replace(/^\$/, '').replace(/,/g, '');
    return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

function creditDate(value) {
    const date = /^\d{4}-\d{2}-\d{2}/.exec(String(value ?? ''))?.[0];
    const parsed = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

// Returns null for a tracker that is not a money credit and 'unrecognized' for
// one that should be but cannot be read. Amounts are never guessed.
function normalizeCreditTracker(entry) {
    if (!entry || typeof entry !== 'object') return 'unrecognized';
    const category = String(entry.category || '').toLowerCase();
    const unit = String(entry.tracker?.targetUnit || '').toUpperCase();
    if (IGNORED_TRACKER_CATEGORIES.includes(category) || (unit && unit !== 'MONETARY')) return null;
    const total = creditAmount(entry.tracker?.targetAmount), used = creditAmount(entry.tracker?.spentAmount);
    const remaining = creditAmount(entry.tracker?.remainingAmount) ?? (total !== null && used !== null ? Math.max(0, total - used) : null);
    const start = creditDate(entry.periodStartDate), end = creditDate(entry.periodEndDate);
    const id = entry.sorBenefitId || entry.benefitId, name = entry.benefitName || entry.progress?.title;
    if (category !== 'usage' || !total || remaining === null || remaining > total || !start || !end || end < start
        || typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim()) return 'unrecognized';
    return { id, name: name.replace(/\s+/g, ' ').trim(), total, remaining, symbol: entry.tracker.targetCurrencySymbol || '$', start, end };
}

function normalizeCreditTrackers(payload, accountToken) {
    // Some answers leave the token out; one that names another card is not ours.
    const blocks = Array.isArray(payload) ? payload.filter(block => block && (!block.accountToken || block.accountToken === accountToken)) : [];
    if (!blocks.length || blocks.some(block => !Array.isArray(block.trackers))) {
        throw new Error('Amex returned a credit list this version does not recognize.');
    }
    const normalized = blocks.flatMap(block => block.trackers).map(normalizeCreditTracker).filter(Boolean);
    return { credits: normalized.filter(credit => credit !== 'unrecognized'), unrecognized: normalized.filter(credit => credit === 'unrecognized').length };
}

async function readCardCredits(accountToken) {
    let result;
    await requestJson(`${SETTINGS.functionsBase}/${CREDIT_TRACKERS_ENDPOINT}`, {
        accountToken, headers: CREDIT_TRACKERS_HEADERS, body: [{ accountToken, locale: 'en-US', limit: 'ALL' }],
        validateResponse: payload => { result = normalizeCreditTrackers(payload, accountToken); return true; }
    });
    return result;
}
