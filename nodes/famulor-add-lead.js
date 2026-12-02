'use strict';

const famulor = require('../lib/famulor');
const { handleInput, envelope, pick, payloadObject } = require('../lib/node-utils');

/**
 * ACTION node: adds a lead (or up to 1000 leads) to a Famulor campaign
 * (POST /campaigns/{id}/leads). If the campaign is running, the lead may be called.
 */
module.exports = function (RED) {
    function FamulorAddLeadNode(config) {
        RED.nodes.createNode(this, config);
        this.famulorConfig = RED.nodes.getNode(config.famulor);
        const node = this;
        node.on('input', function (msg, send, done) {
            handleInput(RED, node, msg, send, done, async (opts) => {
                const p = payloadObject(msg);
                const campaignId = pick(msg.campaign_id, p.campaign_id, config.campaignId);
                let leads;
                if (Array.isArray(msg.payload)) {
                    leads = msg.payload;
                } else {
                    leads = {
                        phone: pick(p.phone, msg.phone, typeof msg.payload === 'string' ? msg.payload : undefined, config.phone),
                        name: pick(p.name, msg.name, config.leadName),
                        email: pick(p.email, msg.email, config.email),
                        custom_fields: pick(p.custom_fields, msg.custom_fields, config.customFields),
                    };
                }
                const payload = await famulor.addLeads(opts, campaignId, leads);
                const out = envelope(payload);
                if (Array.isArray(out.payload)) {
                    const created = out.meta && out.meta.created !== undefined ? out.meta.created : out.payload.length;
                    out.statusText = `${created} leads added`;
                } else {
                    out.statusText = 'lead added';
                }
                return out;
            });
        });
    }
    RED.nodes.registerType('famulor-add-lead', FamulorAddLeadNode);
};
