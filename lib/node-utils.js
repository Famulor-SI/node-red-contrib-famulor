'use strict';

const famulor = require('./famulor');

/** Returns client options from a famulor-config node, or throws a FamulorError. */
function clientOptions(RED, node) {
    const cfg = node.famulorConfig;
    if (!cfg) throw new famulor.FamulorError('No Famulor config node selected.');
    return cfg.clientOptions();
}

/**
 * Runs an async Famulor operation for an incoming message and handles status, output and errors.
 * @param {object} node Node-RED node
 * @param {object} msg incoming message
 * @param {Function} send
 * @param {Function} done
 * @param {Function} op async (opts) => {payload, meta}
 */
function handleInput(RED, node, msg, send, done, op) {
    send = send || function () { node.send.apply(node, arguments); };
    done = done || function (err) { if (err) node.error(err, msg); };
    node.status({ fill: 'blue', shape: 'dot', text: 'requesting' });
    Promise.resolve()
        .then(() => op(clientOptions(RED, node)))
        .then((result) => {
            msg.payload = result.payload;
            msg.famulor = Object.assign({}, msg.famulor, { meta: result.meta || {} });
            delete msg.error;
            delete msg.statusCode;
            node.status({ fill: 'green', shape: 'dot', text: result.statusText || 'ok' });
            send(msg);
            done();
        })
        .catch((err) => {
            const message = famulor.scrub(err && err.message ? err.message : String(err));
            if (err && err.statusCode !== undefined) msg.statusCode = err.statusCode;
            node.status({ fill: 'red', shape: 'ring', text: err && err.statusCode ? `error ${err.statusCode}` : 'error' });
            done(new Error(message));
        });
}

/** Splits a {data, meta} envelope into node output. */
function envelope(payload, statusText) {
    const data = famulor.unwrap(payload);
    const meta = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.meta : undefined;
    let text = statusText;
    if (!text) {
        if (Array.isArray(data)) {
            const total = meta && meta.pagination && meta.pagination.total;
            text = total !== undefined && total !== null ? `${data.length} of ${total}` : `${data.length} items`;
        } else {
            text = 'ok';
        }
    }
    return { payload: data, meta: meta || {}, statusText: text };
}

function pick(...values) {
    return famulor.firstDefined(...values);
}

function payloadObject(msg) {
    return msg && msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload) ? msg.payload : {};
}

module.exports = { handleInput, envelope, pick, payloadObject };
