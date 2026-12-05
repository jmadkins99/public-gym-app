// A full device, for cases that check what the app does when localStorage
// refuses the history copy.
//
//   await installQuota(page);   // before page.goto
//   // then, inside a page.evaluate probe:
//   const allow = refuseHistoryWrites();   // every write of a key ending in
//   ...                                    // 'gymWorkoutHistory' now throws
//   allow();                               // writes work again
//
// installQuota defines `window.refuseHistoryWrites` with evaluateOnNewDocument,
// so it survives reloads. Writes of other keys always go through.

function QUOTA_JS() {
    window.refuseHistoryWrites = () => {
        const realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (String(key).endsWith('gymWorkoutHistory')) {
                throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
            }
            return realSetItem.call(this, key, value);
        };
        return () => { Storage.prototype.setItem = realSetItem; };
    };
}

async function installQuota(page) {
    await page.evaluateOnNewDocument(QUOTA_JS);
}

module.exports = { installQuota };
