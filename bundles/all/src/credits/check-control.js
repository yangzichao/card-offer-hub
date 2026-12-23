// "Check Amex credits" works on the bank's own site, where its panel registered
// the action. Everywhere else it is a link to that site.
function hubMountCreditChecks(root, context, finished) {
    const container = root.getElementById('hub-credit-checks'), status = root.getElementById('hub-credit-status');
    for (const bank of HUB_BANKS.filter(bank => bank.readSavedCredits)) {
        const action = bank.id === context.bankId ? context.actions?.checkCredits : null;
        if (!action) {
            const link = hubNode('a', `Open ${bank.label} to check credits`, 'hub-button');
            link.href = bank.url;
            link.setAttribute('aria-label', `Open ${bank.label} to check credits`);
            container.append(link);
            continue;
        }
        const check = hubNode('button', `Check ${bank.label} credits`, 'primary'), stop = hubNode('button', 'Stop', 'stop');
        check.type = stop.type = 'button';
        check.setAttribute('aria-label', `Check ${bank.label} credits`);
        stop.setAttribute('aria-label', `Stop checking ${bank.label} credits`);
        stop.hidden = true;
        check.disabled = Boolean(action.blockedReason());
        status.textContent = action.blockedReason();
        stop.onclick = () => { stop.disabled = true; action.stop(); };
        check.onclick = async () => {
            check.disabled = true;
            stop.hidden = stop.disabled = false;
            await action.start(message => { status.textContent = message; });
            stop.hidden = true;
            check.disabled = Boolean(action.blockedReason());
            finished();
        };
        container.append(check, stop);
    }
}
