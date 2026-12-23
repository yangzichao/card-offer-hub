// "Keep me signed in": after one click, read the account list every few minutes
// for up to an hour. It is the same same-origin read card detection uses, sent
// through the tab lock and the serial request slot like every other request.
// A task here or in another tab already uses the session, so the check skips then.
async function runAmexSignedInCheck() {
    if (state.busy || state.requestInFlight || Date.now() < state.cooldownUntil) return 'skipped';
    if (!navigator.locks?.request) throw new Error('This browser does not support the required tab lock. Use current Chrome.');
    return navigator.locks.request(__USERSCRIPT_ID__, { ifAvailable: true }, async lock => {
        if (!lock || state.busy) return 'skipped';
        state.busy = 'keep-alive';
        state.cancelRequested = false;
        render();
        try {
            restorePacing();
            await requestJson(AMEX_MEMBER_URL, { validateResponse: payload => Array.isArray(payload?.accounts) });
            return 'checked';
        } catch (error) {
            if (error instanceof HttpStatusError && [401, 403].includes(error.status)) {
                throw new Error(`Amex answered HTTP ${error.status}: you are probably signed out. Sign in, then start again.`);
            }
            throw error;
        } finally {
            state.busy = null;
            state.cancelRequested = false;
            render();
        }
    });
}

const amexSessionKeepAlive = createHubSessionKeepAlive({
    runCheck: runAmexSignedInCheck,
    onChange: () => renderControls()
});

function toggleSessionKeepAlive() {
    if (amexSessionKeepAlive.getStatus().active) amexSessionKeepAlive.stop();
    else amexSessionKeepAlive.start();
}
