'use strict';

const famulor = require('../lib/famulor');
const { handleInput, envelope, pick, payloadObject } = require('../lib/node-utils');

/**
 * ACTION node: every message that reaches it places a REAL outbound phone call
 * through Famulor (POST /calls) and consumes credits. Disabled until the
 * "I understand" checkbox (config.confirm) is ticked.
 */
module.exports = function (RED) {
    function FamulorOutboundCallNode(config) {
        RED.nodes.createNode(this, config);
        this.famulorConfig = RED.nodes.getNode(config.famulor);
        const node = this;
        const confirmed = config.confirm === true || config.confirm === 'true';
        if (!confirmed) node.status({ fill: 'yellow', shape: 'ring', text: 'not armed' });
        node.on('input', function (msg, send, done) {
            if (!confirmed) {
                node.status({ fill: 'yellow', shape: 'ring', text: 'not armed' });
                const err = new Error('Outbound call node is not armed: tick "I understand this places real phone calls" in the node settings. No call was placed.');
                if (done) done(err); else node.error(err, msg);
                return;
            }
            handleInput(RED, node, msg, send, done, async (opts) => {
                const p = payloadObject(msg);
                const toNumber = pick(
                    p.to_number,
                    msg.to_number,
                    typeof msg.payload === 'string' ? msg.payload : undefined,
                    config.toNumber
                );
                const payload = await famulor.startOutboundCall(opts, {
                    assistant_id: pick(p.assistant_id, msg.assistant_id, config.assistantId),
                    to_number: toNumber,
                    phone_number_id: pick(p.phone_number_id, msg.phone_number_id, config.phoneNumberId),
                    lead: pick(p.lead, msg.lead, config.lead),
                    variables: pick(p.variables, msg.variables, config.variables),
                });
                const out = envelope(payload);
                const status = out.payload && out.payload.status;
                out.statusText = status ? `call ${status}` : 'call started';
                return out;
            });
        });
    }
    RED.nodes.registerType('famulor-outbound-call', FamulorOutboundCallNode);
};
