// Keeps a bank sign-in in use for a bounded time after one explicit click.
// Nothing starts on page load and nothing survives a reload. Each check is one
// read request the bank adapter sends through its own tab lock and serial slot.
// Any failure ends the session keep-alive; it never retries on its own.
const HUB_KEEP_ALIVE_DURATION_MILLISECONDS = 60 * 60 * 1000;
const HUB_KEEP_ALIVE_INTERVAL_MILLISECONDS = 4 * 60 * 1000;

// runCheck resolves 'checked' after one successful read, or 'skipped' when a task
// here or in another tab is already using the session, or a cooldown forbids requests.
function createHubSessionKeepAlive({ runCheck, onChange = () => {},
    durationMilliseconds = HUB_KEEP_ALIVE_DURATION_MILLISECONDS,
    intervalMilliseconds = HUB_KEEP_ALIVE_INTERVAL_MILLISECONDS }) {
    const status = { active: false, endsAt: 0, lastCheckedAt: 0, message: '' };
    let timer = null;
    let generation = 0;

    function snapshot() {
        return { ...status, intervalMilliseconds, durationMilliseconds };
    }
    function finish(message) {
        generation += 1;
        if (timer !== null) clearTimeout(timer);
        timer = null;
        status.active = false;
        status.endsAt = 0;
        status.message = message;
        onChange(snapshot());
    }
    function scheduleNextCheck() {
        const remaining = status.endsAt - Date.now();
        if (remaining <= 0) return finish('Stopped keeping you signed in: the hour is up.');
        const scheduledGeneration = generation;
        timer = setTimeout(() => {
            timer = null;
            if (scheduledGeneration === generation) void runOneCheck();
        }, Math.min(intervalMilliseconds, remaining));
    }
    async function runOneCheck() {
        if (!status.active) return;
        if (Date.now() >= status.endsAt) return finish('Stopped keeping you signed in: the hour is up.');
        const checkGeneration = generation;
        let result;
        try {
            result = await runCheck();
        } catch (error) {
            if (checkGeneration === generation) finish(`Stopped keeping you signed in. ${error?.message || 'The check failed.'}`);
            return;
        }
        if (checkGeneration !== generation) return;
        if (result === 'checked') status.lastCheckedAt = Date.now();
        onChange(snapshot());
        scheduleNextCheck();
    }
    function start() {
        if (status.active) return;
        generation += 1;
        status.active = true;
        status.endsAt = Date.now() + durationMilliseconds;
        status.lastCheckedAt = 0;
        status.message = '';
        onChange(snapshot());
        // The first check runs now, so a session that already ended shows up at once.
        void runOneCheck();
    }
    function stop() {
        if (status.active) finish('Stopped keeping you signed in.');
    }
    return { start, stop, getStatus: snapshot };
}
