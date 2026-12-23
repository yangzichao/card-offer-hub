// The add/edit form for a credit you type in. It reports a finished credit; the
// dialog saves it and draws the list again.
function hubCreditFormMarkup() {
    const resets = Object.entries(HUB_CREDIT_RESETS).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
    return `<form id="hub-credit-form" class="hub-credit-form" aria-label="Add or edit a credit" hidden>
        <label>Card<input id="hub-credit-card" aria-label="Card name" list="hub-credit-cards" autocomplete="off" maxlength="80" required></label><datalist id="hub-credit-cards"></datalist>
        <label>Credit<input id="hub-credit-name" aria-label="Credit name" autocomplete="off" maxlength="80" placeholder="Travel, dining, streaming…" required></label>
        <label>Amount each period ($)<input id="hub-credit-amount" aria-label="Amount each period in dollars" type="number" inputmode="decimal" min="0.01" step="0.01" required></label>
        <label>Used so far this period ($)<input id="hub-credit-used" aria-label="Amount used this period in dollars" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0"></label>
        <label>Resets<select id="hub-credit-resets" aria-label="How often the credit resets">${resets}</select></label>
        <label id="hub-credit-renewal-field">Card renewal date (any year)<input id="hub-credit-renewal" aria-label="Card renewal date" type="date"></label>
        <div class="hub-credit-form-buttons"><button type="submit" class="primary" aria-label="Save credit">Save credit</button><button type="button" id="hub-credit-cancel" aria-label="Cancel editing">Cancel</button>
        <button type="button" id="hub-credit-delete" class="stop" aria-label="Delete this credit">Delete</button></div></form>`;
}
function hubBindCreditForm(root, { save, remove, knownCards }) {
    const at = suffix => root.getElementById(`hub-credit-${suffix}`);
    const form = at('form');
    let editing = null;
    const showRenewal = () => {
        const byCardYear = at('resets').value === 'card-year';
        at('renewal-field').hidden = !byCardYear;
        at('renewal').required = byCardYear;
    };
    const close = () => { form.hidden = true; editing = null; };
    at('resets').onchange = showRenewal;
    at('cancel').onclick = close;
    at('delete').onclick = () => { const id = editing.manual.id; close(); remove(id); };
    form.onsubmit = event => {
        event.preventDefault();
        const resets = at('resets').value;
        const credit = { id: editing?.manual.id || crypto.randomUUID(), card: at('card').value.trim(), name: at('name').value.trim(),
            amount: Number(at('amount').value), resets, renewsOn: resets === 'card-year' ? at('renewal').value.slice(5) : '' };
        if (!hubIsManualCredit(credit)) return;
        const used = Math.min(Number(at('used').value) || 0, credit.amount);
        if (save(credit, used)) close();
    };
    return function open(credit = null) {
        editing = credit;
        const manual = credit?.manual;
        at('cards').replaceChildren(...knownCards().map(card => { const option = hubNode('option'); option.value = card; return option; }));
        at('card').value = manual?.card || '';
        at('name').value = manual?.name || '';
        at('amount').value = manual?.amount ?? '';
        at('used').value = credit?.usedAmount || '';
        at('resets').value = manual?.resets || 'month';
        at('renewal').value = manual?.resets === 'card-year' ? hubAddDays(credit.end, 1) : '';
        at('delete').hidden = !manual;
        showRenewal();
        form.hidden = false;
        at('card').focus();
    };
}
