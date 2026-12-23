function openHubCredits(launcher, context = {}) {
    if (document.getElementById('card-offer-hub-credits')) return;
    const host = hubNode('div');
    host.id = 'card-offer-hub-credits';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${HUB_CREDIT_STYLES}</style>
      <dialog aria-labelledby="hub-credits-title">
        <header><div class="hub-heading"><div class="hub-eyebrow">Card Offer Hub · All Banks</div><h2 id="hub-credits-title">Card credits</h2></div>
          <button class="hub-close" aria-label="Close card credits">×</button></header>
        <div class="hub-search-content">
          <p class="hub-search-intro">Statement credits you have not used yet. Every bank panel reminds you before they expire.</p>
          <div class="hub-credit-actions"><span id="hub-credit-checks" class="hub-credit-actions" style="margin:0"></span>
            <button type="button" id="hub-credit-add" aria-label="Add a credit">Add a credit</button>
            <button type="button" id="hub-credit-calendar" aria-label="Download calendar reminders" title="Download repeating reminders, one week before each deadline, for your calendar app">Calendar reminders</button></div>
          <p id="hub-credit-status" class="hub-credit-note" role="status" aria-live="polite"></p>
          <p id="hub-credit-errors" class="hub-search-error" role="alert"></p>
          ${hubCreditFormMarkup()}
          <div id="hub-credit-total" class="hub-credit-total"></div><div id="hub-credit-groups"></div>
        </div>
      </dialog>`;
    const status = root.getElementById('hub-credit-status');
    let saved, openForm;
    const actions = {
        markUsed: credit => finish(hubMarkCreditUsed(credit, credit.total, hubToday())),
        undo: credit => finish(hubMarkCreditUsed(credit, 0, hubToday())),
        edit: credit => openForm(credit)
    };
    const render = () => {
        const today = hubToday();
        saved = hubReadCredits(today);
        hubRenderCredits(root, saved, today, actions);
        root.getElementById('hub-credit-calendar').disabled = !hubBuildCreditCalendar(saved.credits);
        context.onChange?.();
    };
    const finish = error => { render(); status.textContent = error; return !error; };
    openForm = hubBindCreditForm(root, {
        save(credit, used) {
            const error = hubSaveManualCredit(credit);
            if (error) return finish(error);
            const today = hubToday();
            return finish(hubMarkCreditUsed({ key: `manual:${credit.id}`, end: hubCreditPeriod(credit.resets, credit.renewsOn, today).end }, used, today));
        },
        remove: id => finish(hubDeleteManualCredit(id)),
        knownCards: () => [...new Set([...saved.credits.map(credit => credit.card), ...hubReadSavedResults().records.map(record => record.card)])].filter(Boolean).sort()
    });
    root.getElementById('hub-credit-add').onclick = () => openForm();
    root.getElementById('hub-credit-calendar').onclick = () => {
        try {
            hubDownloadTextFile(HUB_CALENDAR_FILE_NAME, hubBuildCreditCalendar(saved.credits), 'text/calendar');
            status.textContent = `Saved ${HUB_CALENDAR_FILE_NAME} to your downloads. Open it to add the reminders to your calendar.`;
        } catch {
            status.textContent = 'The calendar file could not be created. Your saved credits were not changed.';
        }
    };
    hubMountCreditChecks(root, context, render);
    const dialog = root.querySelector('dialog');
    const close = () => { dialog.close(); host.remove(); if (launcher?.isConnected) launcher.focus(); };
    root.querySelector('.hub-close').onclick = close;
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); close(); }
    });
    document.body.append(host);
    render();
    dialog.showModal();
}
