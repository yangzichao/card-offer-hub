// The card picker folds to one line ("3 of 5 cards selected") once cards are
// chosen, so a returning user lands on the actions and the offers. It decides
// only on the first draw; after that it stays the way the user left it, except
// that it always opens when no card is selected.
function hubScopePickerMarkup(contentMarkup) {
    return `<details id="hub-scope" class="hub-scope" open><summary id="hub-scope-summary">Choose cards</summary>${contentMarkup}</details>`;
}
function hubRenderScopeSummary(root, { selected, total, note = '' }) {
    const picker = root?.getElementById('hub-scope');
    if (!picker) return;
    root.getElementById('hub-scope-summary').textContent = total
        ? [`${selected} of ${total} cards selected`, note].filter(Boolean).join(' · ') : 'No cards loaded yet';
    if (!selected) picker.open = true;
    else if (!picker.dataset.drawn) picker.open = false;
    picker.dataset.drawn = 'true';
}
