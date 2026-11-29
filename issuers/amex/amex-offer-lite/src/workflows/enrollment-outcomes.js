// Tallies one Add run by the status each explicit answer produced. Only ENROLLED
// counts as added; the others are reported separately, never as a success.
// Declines keep Amex's short explanation codes so the summary says why.
function createEnrollmentTally() {
    return { ENROLLED: 0, ON_OTHER_CARD: 0, FAILED: 0, UNCONFIRMED: 0, declineCodes: new Map() };
}

function recordEnrollmentAnswer(tally, { status, code }) {
    tally[status]++;
    if (status === 'FAILED' && code) tally.declineCodes.set(code, (tally.declineCodes.get(code) || 0) + 1);
}

// " (PZN2001 ×2, no code)"; nothing when no decline carried a code.
function enrollmentDeclineCodes(tally) {
    const label = (code, count) => count > 1 ? `${code} ×${count}` : code;
    const labels = [...tally.declineCodes].map(([code, count]) => label(code, count));
    if (!labels.length) return '';
    const withoutCode = tally.FAILED - [...tally.declineCodes.values()].reduce((sum, count) => sum + count, 0);
    if (withoutCode > 0) labels.push(label('no code', withoutCode));
    return ` (${labels.join(', ')})`;
}

function enrollmentTallySummary(tally) {
    return [
        `${tally.ENROLLED} offers added`,
        tally.ON_OTHER_CARD ? `${tally.ON_OTHER_CARD} already on another card` : '',
        tally.FAILED ? `${tally.FAILED} declined by Amex${enrollmentDeclineCodes(tally)}` : '',
        tally.UNCONFIRMED ? `${tally.UNCONFIRMED} unconfirmed; scan to check them` : ''
    ].filter(Boolean).join(' · ') + '.';
}
