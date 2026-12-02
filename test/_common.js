'use strict';

const helper = require('node-red-node-test-helper');
const nock = require('nock');

helper.init(require.resolve('node-red'));

const BASE = 'https://app.famulor.io';
const API = '/api/v1';
const KEY = 'fam_test_unit_key_123';
const IDS = {
    assistant: 'a1b2c3d4-0000-4000-8000-000000000001',
    campaign: 'ca1b2c3d-0000-4000-8000-000000000030',
    call: 'c1b2c3d4-0000-4000-8000-000000000010',
    phone: 'b1b2c3d4-0000-4000-8000-000000000020',
};

function configNode() {
    return { id: 'cfg', type: 'famulor-config', name: 'Famulor', baseUrl: 'https://app.famulor.io/api/v1', timeout: 30 };
}

const creds = { cfg: { apiKey: KEY } };

/** Collects errors logged by a node (done(err) / node.error). */
function waitForError(n) {
    return new Promise((resolve) => {
        n.on('call:error', (call) => resolve(call));
    });
}

module.exports = { helper, nock, BASE, API, KEY, IDS, configNode, creds, waitForError };
