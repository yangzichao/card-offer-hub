// One line under the panel header, also while the panel is minimized, when an
// unused credit is about to expire. It is drawn from saved data when the panel
// mounts and after a change in the dialog: no timer and no request.
const HUB_CREDIT_REMINDER_STYLES = `.hub-credit-reminder{flex:none;display:flex;align-items:center;max-width:438px;border-bottom:1px solid var(--hub-warn-line);background:var(--hub-warn-bg)}
.hub-credit-reminder button{min-height:30px;border:0;background:transparent;color:var(--hub-warn-ink);font-size:12px}.hub-credit-reminder button:not(:disabled):hover{background:var(--hub-warn-line)}
.hub-credit-reminder-open{flex:1;min-width:0;padding:5px 4px 5px 14px;overflow:hidden;text-align:left;text-overflow:ellipsis;white-space:nowrap}.hub-credit-reminder-hide{flex:none;width:32px;padding:0}`;
function hubCreditReminderText(credits, today, bankId) {
    const soon = credits.filter(credit => credit.status === 'soon');
    if (soon.length) {
        const first = soon.filter(credit => credit.end === soon[0].end), rest = soon.slice(first.length);
        return `${hubUnusedTotal(first)} in credits ends ${hubShortDate(soon[0].end, today)} · ${hubDaysLeftText(soon[0].daysLeft)}${rest.length ? ` · ${hubUnusedTotal(rest)} more soon` : ''}`;
    }
    // Without a new check these credits would silently stop reminding you. Only
    // the bank's own site can check them, so only its panel says so.
    const ended = credits.filter(credit => credit.status === 'ended' && credit.bank?.id === bankId);
    return ended.length ? `${ended.length} ${ended.length === 1 ? 'credit has' : 'credits have'} a new period · check again` : '';
}
function hubDrawCreditReminder(root, context) {
    root.querySelector('.hub-credit-reminder')?.remove();
    const today = hubToday(), { credits, hiddenToday } = hubReadCredits(today);
    const text = hiddenToday ? '' : hubCreditReminderText(credits, today, context.bankId);
    if (!text) return;
    const strip = hubNode('div', '', 'hub-credit-reminder');
    const open = hubNode('button', text, 'hub-credit-reminder-open'), hide = hubNode('button', '×', 'hub-credit-reminder-hide');
    open.type = hide.type = 'button';
    open.title = text;
    open.setAttribute('aria-label', `Open card credits. ${text}`);
    open.onclick = () => openHubCredits(open, context);
    hide.setAttribute('aria-label', 'Hide the credit reminder until tomorrow');
    hide.title = 'Hide until tomorrow';
    hide.onclick = () => {
        const error = hubHideCreditReminder(today);
        if (error) open.textContent = open.title = error;
        else strip.remove();
    };
    strip.append(hubNode('style', HUB_CREDIT_REMINDER_STYLES), open, hide);
    root.querySelector('header').after(strip);
}
// Returns the "Card credits" button for the panel and draws the reminder.
function hubMountCredits(root, configuration, actions = {}) {
    const context = { bankId: configuration.id, actions };
    context.onChange = () => hubDrawCreditReminder(root, context);
    const launcher = hubNode('button', 'Card credits', 'hub-credits-launcher');
    launcher.type = 'button';
    launcher.setAttribute('aria-label', 'Card credits');
    launcher.title = 'See the statement credits you have not used yet';
    launcher.onclick = () => openHubCredits(launcher, context);
    context.onChange();
    return launcher;
}
