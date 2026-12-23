function hubWorkflowMarkup(scopeMarkup, { bank, template, extraReviewMarkup = '', readOnly = false, offerView = false,
    scanLabel = 'Scan offers', scanDescription = 'Scan to refresh saved offers. Nothing runs until you click.' } = {}) {
    const view = template.view;
    const scopeContent = `<p class="muted hub-scope-hint">${view.scopeHint}</p>${scopeMarkup}`;
    return `<div class="panel" data-workflow="${template.type}">
      <header><h2></h2><button id="collapse" aria-label="Minimize ${bank} panel" aria-expanded="true">−</button></header>
      <div id="body">
        <section class="hub-step" data-step="scope"><h3>${view.scopeTitle}</h3>
          ${view.foldsScope ? hubScopePickerMarkup(scopeContent) : scopeContent}</section>
        <section class="hub-step" data-step="review"><h3>${view.offersTitle}</h3>
          <div class="hub-command">
            <div class="actions hub-primary-actions"><button id="scan" aria-label="${scanLabel}" title="${scanDescription}">${scanLabel}</button>
              <button id="add" class="primary" aria-label="Add all offers" aria-describedby="hub-action-reason" ${readOnly ? 'hidden' : ''}>Add all offers</button>
              <button id="stop" class="stop" aria-label="Stop" hidden>Stop</button></div>
            <p id="hub-action-reason" class="hub-action-reason" role="note"></p>
            <div id="hub-progress" class="hub-progress" role="progressbar" aria-label="Task progress" hidden><span></span></div>
            <div id="status" class="hub-status" role="status" aria-live="polite"></div><div id="storage-error" class="error hub-storage-error" role="alert"></div>
          </div>
          ${readOnly ? `<p id="enrollment-notice" class="notice">Add offers on the ${bank} website.</p>` : ''}
          <div class="hub-search-field"><input id="search" type="search" aria-label="Search saved offers" placeholder="Search saved offers">
            <button id="hub-clear-search" class="hub-clear-search" aria-label="Clear search" hidden>Clear search</button></div>
          ${offerView ? hubOfferViewMarkup() : ''}
          <p class="muted hub-search-rule" hidden>${view.searchRule}</p>
          <p id="counts" class="muted hub-counts"></p>${extraReviewMarkup ? `<div class="actions hub-selection-bar">${extraReviewMarkup}</div>` : ''}
          <div id="offers" class="offers"></div>
        </section>
        <footer><p id="workspace-cache" class="muted"></p>${hubPacingDetailsMarkup()}</footer>
      </div></div>`;
}
function hubMatchesSearch(offer, query) {
    return [offer.merchant, offer.name, offer.title, offer.description, offer.headline, offer.category]
        .filter(value => typeof value === 'string').join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
function hubOfferStatusLabel(status) {
    if (['AVAILABLE', 'ELIGIBLE', 'NEW'].includes(status)) return 'Available';
    if (['ENROLLED', 'ACTIVATED'].includes(status)) return 'Added';
    if (['UNCONFIRMED', 'UNKNOWN', 'FAILED', 'CONFLICT'].includes(status)) return 'Needs review';
    return 'Skipped';
}
function hubShowEmptyNote(container, message) {
    const note = document.createElement('p');
    note.className = 'muted hub-empty-note';
    note.textContent = message;
    container.append(note);
}
function hubShowEmptyOffers(container, query) {
    hubShowEmptyNote(container, query.trim() ? 'No offers match your search. Clear search to view all saved offers in this scope.' : 'No offers in this scope yet. Choose your scope and scan to refresh.');
}
function hubSetActionLabel(control, label, count = null) {
    if (!control) return;
    control.textContent = count === null ? label : `${label} (${count})`;
    control.setAttribute('aria-label', label);
}
function renderHubWorkflow(root, { template, count, hasScope = true, needsScan = false, busy = false,
    storageError = '', readOnly = false, coolingDown = false, progress = null, skipped = 0 } = {}) {
    const add = root.getElementById('add') || root.getElementById('btn-enroll-all');
    hubSetActionLabel(add, 'Add all offers', busy ? null : count);
    add.disabled = Boolean(busy || storageError || readOnly || coolingDown || !hasScope || needsScan || !count);
    add.classList.toggle('primary', !add.disabled);
    const scan = root.getElementById('scan') || root.getElementById('btn-scan');
    scan?.classList.toggle('primary', add.disabled && !busy);
    const stop = root.getElementById('stop') || root.getElementById('btn-stop');
    stop.hidden = !busy;
    const reason = root.getElementById('hub-action-reason');
    reason.textContent = storageError ? 'Resolve the storage error before continuing.'
        : busy ? progress ? `Adding ${progress.completed} of ${progress.total}. The task keeps its original scope while you search or switch tabs.` : 'Working. Use Stop to end the current task.'
        : readOnly ? ''
        : coolingDown ? 'Waiting for the bank cooldown. Start again manually when it ends.'
        : !hasScope ? template.view.emptyScope
        : needsScan ? 'Refresh offers before adding.'
        : !count && skipped ? hubSkippedOffersReason(skipped)
        : !count ? 'No available offers in this scope. Scan again to refresh.'
        : '';
    reason.hidden = !reason.textContent;
    hubRenderTaskProgress(root, { busy, completed: progress?.completed, total: progress?.total });
    hubRenderSearchControls(root, readOnly);
}

// Add has nothing to do only because the small-offer minimum hides every offer.
function hubSkippedOffersReason(skipped) {
    return skipped === 1 ? 'Your minimum value hides the 1 offer you could add. Lower it under Filter & sort to add it.'
        : `Your minimum value hides all ${skipped} offers you could add. Lower it under Filter & sort to add them.`;
}
function hubRenderSearchControls(root, readOnly = false) {
    const search = root.getElementById('search') || root.getElementById('input-search');
    const hasQuery = Boolean(search.value.trim());
    root.getElementById('hub-clear-search').hidden = !hasQuery;
    root.querySelector('.hub-search-rule').hidden = !hasQuery || readOnly;
}
