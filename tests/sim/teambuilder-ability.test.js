'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getBaseAbility } = require('../../js/teambuilder/ability-utils.js');

test('team builder preserves a selected secondary ability and falls back when it is invalid', () => {
    const options = ['Sand Veil', 'Rough Skin'];
    assert.equal(getBaseAbility(options, 'Rough Skin'), 'Rough Skin');
    assert.equal(getBaseAbility(options, 'roughskin'), 'Rough Skin');
    assert.equal(getBaseAbility(options, 'Blaze'), 'Sand Veil');
    assert.equal(getBaseAbility(options, ''), 'Sand Veil');
});
