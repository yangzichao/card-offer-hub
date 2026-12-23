// The panel folds what a returning user rarely needs. Tests open it the way a
// person does, by its summary line, and only when it is closed.
async function openDisclosure(page, summarySelector) {
    const summary = page.locator(summarySelector);
    if (await summary.count() && !(await summary.evaluate(element => element.parentElement.open))) await summary.click();
}
const openCardPicker = page => openDisclosure(page, '#hub-scope-summary');
const openOfferFilters = page => openDisclosure(page, '#hub-view-filter-summary');
module.exports = { openCardPicker, openOfferFilters };
