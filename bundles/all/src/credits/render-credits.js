const HUB_CREDIT_GROUPS = Object.freeze([['soon', 'Use soon'], ['later', 'Later'], ['ended', 'New period · check again'], ['used', 'Used this period']]);
function hubCreditRow(credit, today, { markUsed, undo, edit }) {
    const row = hubNode('li', '', `hub-credit ${credit.status}`);
    const text = hubNode('div', '', 'hub-credit-text');
    const details = hubNode('span', `${credit.card} · `);
    details.append(hubNode('span', credit.status === 'ended' ? `ended ${hubShortDate(credit.end, today)}`
        : `ends ${hubShortDate(credit.end, today)}${credit.status === 'soon' ? ` · ${hubDaysLeftText(credit.daysLeft)}` : ''}`, 'hub-credit-due'));
    if (credit.checkedAt) row.title = `${credit.bank.label} checked ${new Date(credit.checkedAt).toLocaleString()}`;
    text.append(hubNode('strong', credit.name), details);
    const amount = hubNode('div', '', 'hub-credit-amount');
    amount.append(hubNode('strong', credit.status === 'ended' ? '—' : hubMoney(credit.remaining, credit.symbol)),
        hubNode('span', credit.status === 'ended' ? `of ${hubMoney(credit.total, credit.symbol)}` : `left of ${hubMoney(credit.total, credit.symbol)}`));
    const buttons = hubNode('div', '', 'hub-credit-buttons');
    const addButton = (label, action) => {
        const button = hubNode('button', label);
        button.type = 'button';
        button.setAttribute('aria-label', `${label}: ${credit.name}, ${credit.card}`);
        button.onclick = action;
        buttons.append(button);
    };
    if (credit.status === 'soon' || credit.status === 'later') addButton('Mark used', () => markUsed(credit));
    if (credit.status === 'used' && credit.markedUsed) addButton('Undo', () => undo(credit));
    if (credit.manual) addButton('Edit', () => edit(credit));
    row.append(text, amount, buttons);
    return row;
}
function hubRenderCredits(root, { credits, errors }, today, actions) {
    const unused = credits.filter(credit => ['soon', 'later'].includes(credit.status)), soon = credits.filter(credit => credit.status === 'soon');
    root.getElementById('hub-credit-errors').textContent = errors.join(' ');
    const total = root.getElementById('hub-credit-total');
    total.replaceChildren();
    if (credits.length) total.append(hubNode('strong', hubUnusedTotal(unused) || '$0'), hubNode('span', soon.length ? `unused · ${hubUnusedTotal(soon)} to use soon` : 'unused · nothing ends soon'));
    const list = root.getElementById('hub-credit-groups');
    const usedWasOpen = list.querySelector('details')?.open;
    list.replaceChildren();
    for (const [status, title] of HUB_CREDIT_GROUPS) {
        const matching = credits.filter(credit => credit.status === status);
        if (!matching.length) continue;
        const group = hubNode('section', '', 'hub-credit-group');
        const rows = hubNode('ul', '', 'hub-credit-list');
        rows.append(...matching.map(credit => hubCreditRow(credit, today, actions)));
        if (status === 'used') {
            const details = hubNode('details');
            details.open = Boolean(usedWasOpen);
            details.append(hubNode('summary', `${title} (${matching.length})`), rows);
            group.append(details);
        } else group.append(hubNode('h3', title), rows);
        list.append(group);
    }
    if (!credits.length) list.append(hubNode('div', 'No credits yet. Check Amex, or add a credit from any card yourself.', 'hub-empty'));
}
