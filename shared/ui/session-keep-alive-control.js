// One toggle in the panel footer. The bank owns the keep-alive controller and
// decides when starting is blocked; this file only draws the current status.
function hubMountSessionKeepAliveControl(root, { onToggle }) {
    const footer = root.querySelector('footer');
    if (!footer || root.getElementById('hub-keep-alive')) return;
    const wrapper = root.ownerDocument.createElement('div');
    wrapper.className = 'hub-keep-alive';
    const toggle = root.ownerDocument.createElement('button');
    toggle.id = 'hub-keep-alive';
    toggle.type = 'button';
    toggle.onclick = onToggle;
    const note = root.ownerDocument.createElement('p');
    note.id = 'hub-keep-alive-status';
    note.className = 'muted hub-fine-print';
    note.setAttribute('role', 'note');
    wrapper.append(toggle, note);
    footer.prepend(wrapper);
}

function hubKeepAliveTime(milliseconds) {
    return new Date(milliseconds).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function renderHubSessionKeepAliveControl(root, keepAliveStatus, { startBlockedReason = '' } = {}) {
    const toggle = root?.getElementById('hub-keep-alive');
    if (!toggle) return;
    const note = root.getElementById('hub-keep-alive-status');
    const minutes = Math.round(keepAliveStatus.intervalMilliseconds / 60000);
    const hours = Math.round(keepAliveStatus.durationMilliseconds / 3600000);
    if (keepAliveStatus.active) {
        hubSetActionLabel(toggle, 'Stop keeping me signed in');
        toggle.setAttribute('aria-pressed', 'true');
        toggle.disabled = false;
        const lastCheck = keepAliveStatus.lastCheckedAt ? `Last check ${hubKeepAliveTime(keepAliveStatus.lastCheckedAt)}.` : 'Checking now.';
        note.textContent = `Signed-in check every ${minutes} min until ${hubKeepAliveTime(keepAliveStatus.endsAt)}. ${lastCheck} Keep this tab open.`;
        return;
    }
    hubSetActionLabel(toggle, `Keep me signed in for ${hours} hour${hours === 1 ? '' : 's'}`);
    toggle.setAttribute('aria-pressed', 'false');
    toggle.disabled = Boolean(startBlockedReason);
    note.textContent = startBlockedReason || keepAliveStatus.message;
}
