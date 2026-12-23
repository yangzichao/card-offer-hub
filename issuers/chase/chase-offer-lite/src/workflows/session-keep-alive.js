// "Keep me signed in": after one click, read one card's offer list every few
// minutes for up to an hour. It reuses the read contract and headers the Chase
// page itself last used, on the card that request named. The response is only a
// signed-in check; saved offers and selections stay untouched.
// A task here or in another tab already uses the session, so the check skips then.
async function runChaseSignedInCheck() {
    if (state.busy || state.requestInFlight || Date.now() < state.cooldownUntil) return 'skipped';
    const session = currentSession();
    if (!navigator.locks?.request) throw new Error('This browser does not support the required tab lock. Use current Chrome.');
    return navigator.locks.request(SETTINGS.id, { ifAvailable: true }, async lock => {
        if (!lock || state.busy) return 'skipped';
        state.busy = true;
        state.activeAction = 'keep-alive';
        state.stopRequested = false;
        renderPanel();
        chaseReadScope = { identity: session.enterprisePartyIdentifier, accountIds: new Set([session.accountId]) };
        try {
            restorePacing();
            await requestJson(buildOffersRequest(session.accountId));
            return 'checked';
        } catch (error) {
            if (error.requestUnconfirmed) {
                throw new Error('Chase did not answer the signed-in check. If Chase shows you signed out, sign in, then start again.');
            }
            throw error;
        } finally {
            chaseReadScope = null;
            state.busy = false;
            state.activeAction = null;
            state.stopRequested = false;
            renderPanel();
        }
    });
}

const chaseSessionKeepAlive = createHubSessionKeepAlive({
    runCheck: runChaseSignedInCheck,
    onChange: () => renderPanel()
});

function toggleSessionKeepAlive() {
    if (chaseSessionKeepAlive.getStatus().active) chaseSessionKeepAlive.stop();
    else chaseSessionKeepAlive.start();
}
