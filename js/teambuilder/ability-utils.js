(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.TeamBuilderAbility = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function getBaseAbility(abilities, selected) {
        const options = Array.isArray(abilities) ? abilities : (abilities ? [abilities] : []);
        const key = String(selected || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (key) {
            const match = options.find((ability) => String(ability).toLowerCase().replace(/[^a-z0-9]/g, '') === key);
            if (match) return match;
        }
        return options[0] || selected || '';
    }

    return { getBaseAbility };
});
