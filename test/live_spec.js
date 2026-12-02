'use strict';

/**
 * LIVE, READ-ONLY checks against the real Famulor API through the Node-RED nodes.
 * Runs only when FAMULOR_TEST_API_KEY is set. Never places calls or writes data:
 * global fetch is wrapped so that any non-GET request fails the test before it is sent.
 * Prints counts only, never the key or payloads.
 */

require('should');
const { helper, nock } = require('./_common');

const KEY = (process.env.FAMULOR_TEST_API_KEY || '').trim();
const BASE_URL = (process.env.FAMULOR_TEST_BASE_URL || 'https://app.famulor.io/api/v1').trim();

const ALL = [
    require('../nodes/famulor-config.js'),
    require('../nodes/famulor-assistants.js'),
    require('../nodes/famulor-campaigns.js'),
    require('../nodes/famulor-calls.js'),
];

function run(type, props, msg, apiKey) {
    const flow = [
        { id: 'cfg', type: 'famulor-config', baseUrl: BASE_URL, timeout: 30 },
        Object.assign({ id: 'n1', type, famulor: 'cfg', wires: [['out']] }, props),
        { id: 'out', type: 'helper' },
    ];
    return helper.load(ALL, flow, { cfg: { apiKey: apiKey || KEY } }).then(() => new Promise((resolve) => {
        const n = helper.getNode('n1');
        helper.getNode('out').on('input', (m) => resolve({ msg: m }));
        n.on('call:error', (call) => resolve({ error: String(call.args[0] && call.args[0].message), msg: call.args[1] }));
        n.receive(msg || {});
    }));
}

(KEY ? describe : describe.skip)('LIVE Famulor API (read-only)', function () {
    this.timeout(60000);
    const realFetch = global.fetch;
    const methods = [];

    before(function (done) {
        nock.cleanAll();
        nock.restore();
        nock.enableNetConnect();
        global.fetch = function (url, init) {
            const method = ((init && init.method) || 'GET').toUpperCase();
            methods.push(method);
            if (method !== 'GET') throw new Error(`LIVE test blocked a ${method} request`);
            return realFetch(url, init);
        };
        helper.startServer(done);
    });
    after(function (done) {
        global.fetch = realFetch;
        methods.every((m) => m === 'GET').should.be.true();
        nock.activate();
        helper.stopServer(done);
    });
    afterEach(function () { return helper.unload(); });

    const out = {};

    it('LIVE lists assistants', async function () {
        const r = await run('famulor-assistants', { limit: 100 });
        (r.error === undefined).should.be.true(r.error);
        r.msg.payload.should.be.an.Array();
        out.assistants = r.msg.famulor.meta.pagination ? r.msg.famulor.meta.pagination.total : r.msg.payload.length;
    });

    it('LIVE lists campaigns', async function () {
        const r = await run('famulor-campaigns', { limit: 100 });
        (r.error === undefined).should.be.true(r.error);
        r.msg.payload.should.be.an.Array();
        out.campaigns = r.msg.famulor.meta.pagination ? r.msg.famulor.meta.pagination.total : r.msg.payload.length;
    });

    it('LIVE lists calls and reads one call', async function () {
        const r = await run('famulor-calls', { operation: 'list', limit: 5 });
        (r.error === undefined).should.be.true(r.error);
        r.msg.payload.should.be.an.Array();
        r.msg.payload.length.should.be.above(0, 'no calls to test get with');
        out.calls = r.msg.famulor.meta.pagination ? r.msg.famulor.meta.pagination.total : r.msg.payload.length;
        await helper.unload();
        const id = r.msg.payload[0].id;
        const d = await run('famulor-calls', { operation: 'get' }, { payload: { id } });
        (d.error === undefined).should.be.true(d.error);
        d.msg.payload.id.should.equal(id);
        out.callFields = Object.keys(d.msg.payload).length;
    });

    it('LIVE unknown call returns 404', async function () {
        const r = await run('famulor-calls', { operation: 'get' }, { call_id: '00000000-0000-4000-8000-000000000000' });
        r.error.should.match(/404/);
        r.msg.statusCode.should.equal(404);
    });

    it('LIVE invalid key returns 401 without leaking it', async function () {
        const r = await run('famulor-assistants', { limit: 1 }, {}, 'fam_invalid_key_for_test');
        r.error.should.match(/401/);
        r.error.should.not.containEql('fam_invalid_key_for_test');
        r.error.should.not.containEql(KEY);
        // eslint-disable-next-line no-console
        console.log(`      LIVE summary: ${out.assistants} assistants, ${out.campaigns} campaigns, ${out.calls} calls, get call ok (fields=${out.callFields}), methods=${[...new Set(methods)].join(',')}`);
    });
});
