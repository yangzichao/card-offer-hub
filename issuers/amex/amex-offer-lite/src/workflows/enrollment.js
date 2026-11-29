// Adds every planned offer in one unattended run: one request at a time, the
// minimum gap between them, no retries, and a stop that takes effect immediately.
// An explicit per-offer answer (declined, already on another card, including an
// HTTP 400 refusal) never ends the run; other HTTP errors, transport failures,
// 429, Stop and storage errors still do.
const CONSECUTIVE_UNCONFIRMED_PAUSE = 3;
// One HTTP 400 refusal is about that offer. Several in a row look like a request
// Amex no longer accepts, so the run pauses before refusing the whole queue.
const CONSECUTIVE_HTTP_400_PAUSE = 3;

async function startEnrollment(groupKey = null) {
    if (!SETTINGS.capabilities.activation || state.busy || Date.now() < state.cooldownUntil) return;
    const plan = enrollmentPlan(groupKey, { forExecution: true });
    if (!plan.length) return;
    state.enrollmentProgress = { total: plan.length, completed: 0 };
    const tally = createEnrollmentTally();
    let consecutiveUnconfirmed = 0;
    let consecutiveHttp400 = 0;
    return runAmexAction('enroll', async () => {
        log(`Adding ${plan.length} offers one at a time via ${CARD_ENROLLMENT_ENDPOINT}, `
            + `${SETTINGS.requestGapMs / 1000}s apart, across ${new Set(plan.map(({ account }) => account.token)).size} cards.`);
        for (const plannedOffer of plan) {
            const answer = await enrollPlannedOffer(plannedOffer);
            recordEnrollmentAnswer(tally, answer);
            state.enrollmentProgress.completed++;
            renderControls();
            // Unconfirmed answers are not explicit. Several in a row suggest the
            // response format changed, so pause before the whole queue turns unknown.
            consecutiveUnconfirmed = answer.status === 'UNCONFIRMED' ? consecutiveUnconfirmed + 1 : 0;
            consecutiveHttp400 = answer.httpStatus === 400 ? consecutiveHttp400 + 1 : 0;
            const remaining = plan.length - state.enrollmentProgress.completed;
            if (consecutiveUnconfirmed >= CONSECUTIVE_UNCONFIRMED_PAUSE && remaining > 0) {
                throw new Error(`Paused: Amex did not confirm ${CONSECUTIVE_UNCONFIRMED_PAUSE} offers in a row; `
                    + `${remaining} offers were not attempted. Scan to check the unconfirmed ones before adding again.`);
            }
            if (consecutiveHttp400 >= CONSECUTIVE_HTTP_400_PAUSE && remaining > 0) {
                throw new Error(`Paused: Amex refused ${CONSECUTIVE_HTTP_400_PAUSE} offers in a row with HTTP 400; `
                    + `${remaining} offers were not attempted. Scan, then add again.`);
            }
        }
        setStatus(`Enrollment complete. ${enrollmentTallySummary(tally)}`);
    }, error => {
        setStatus(`${error.message} ${enrollmentTallySummary(tally)}`);
    });
}
