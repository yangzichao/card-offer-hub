// A Blob link the user clicked for; nothing leaves the browser.
function hubDownloadTextFile(fileName, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = hubNode('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    try { link.click(); }
    finally { link.remove(); URL.revokeObjectURL(url); }
}
