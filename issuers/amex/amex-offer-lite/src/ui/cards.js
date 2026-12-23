function cardRow(account, index, cardCount) {
    const row = element('div', '', 'card');
    row.append(cardDragHandle(account));
    row.append(element('span', `${index + 1}`, 'card-rank'));
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.whitelist.has(account.token);
    checkbox.disabled = Boolean(state.busy);
    checkbox.setAttribute('aria-label', `Whitelist ${account.cardName}`);
    checkbox.onchange = () => setCardWhitelisted(account.token, checkbox.checked);
    const details = element('div', '', 'card-info');
    details.append(element('div', account.cardName));
    // One line per card: the counts, or why there are none. A complete scan needs no label.
    const counts = accountOfferCounts(account.token);
    if (counts) details.append(element('div', `${counts.complete ? '' : 'Observed so far: '}${counts.eligible} eligible · ${counts.enrolled} added · ${counts.total} total`, 'card-counts'));
    const report = state.scanReports.get(account.token) || (checkbox.checked ? 'Not scanned yet' : '');
    if (report && report !== 'Complete') details.append(element('div', report, 'card-report'));
    const scannedAt = state.offerScanTimes.get(account.token);
    if (scannedAt) details.title = `Last scan: ${new Date(scannedAt).toLocaleString()}`;
    row.append(checkbox, details, cardPriorityControls(account, index, cardCount));
    makeCardDropTarget(row, account);
    return row;
}

function renderCards() {
    const list = uiElement('card-list');
    if (!list) return;
    list.replaceChildren();
    const count = selectedAccounts().length;
    const incomplete = selectedAccounts().filter(account => state.scanReports.get(account.token)?.startsWith('Incomplete')).length;
    hubRenderScopeSummary(panelRoot.shadowRoot, { selected: count, total: state.accounts.length, note: incomplete ? `${incomplete} incomplete` : '' });
    const missingCount = state.whitelist.size - count;
    uiElement('whitelist-summary').textContent = !state.detected ? 'New cards are never selected automatically.'
        : missingCount ? `${missingCount} saved ${missingCount === 1 ? 'selection is' : 'selections are'} missing from this card list and will not be scanned.` : '';
    uiElement('saved-cards-status').textContent = state.savedCardsError;
    const accounts = prioritizedAccounts();
    accounts.forEach((account, index) => list.append(cardRow(account, index, accounts.length)));
}
