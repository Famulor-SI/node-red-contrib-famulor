'use strict';

require('should');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');

describe('package structure', function () {
    it('declares node-red metadata and engines', function () {
        pkg.keywords.should.containEql('node-red');
        pkg.engines.node.should.equal('>=18');
        pkg.should.have.property('node-red');
        pkg['node-red'].version.should.equal('>=3.0.0');
        Object.keys(pkg['node-red'].nodes).should.eql([
            'famulor-config', 'famulor-assistants', 'famulor-campaigns', 'famulor-calls', 'famulor-outbound-call', 'famulor-add-lead',
        ]);
    });

    it('has a .js and .html file for every node and registers the matching type', function () {
        for (const [type, file] of Object.entries(pkg['node-red'].nodes)) {
            fs.existsSync(path.join(root, file)).should.be.true(file);
            const html = fs.readFileSync(path.join(root, file.replace(/\.js$/, '.html')), 'utf8');
            html.should.containEql(`registerType('${type}'`);
            html.should.containEql(`data-template-name="${type}"`);
            html.should.containEql(`data-help-name="${type}"`);
        }
    });

    it('ships the Famulor icon', function () {
        const buf = fs.readFileSync(path.join(root, 'nodes/icons/famulor.png'));
        buf.slice(1, 4).toString().should.equal('PNG');
    });

    it('ships valid example flows that only use known node types', function () {
        const known = new Set(Object.keys(pkg['node-red'].nodes).concat([
            'inject', 'debug', 'http in', 'http response', 'function', 'change', 'switch', 'catch', 'comment', 'tab', 'split', 'template',
        ]));
        const files = fs.readdirSync(path.join(root, 'examples')).filter((f) => f.endsWith('.json'));
        files.length.should.be.above(0);
        for (const f of files) {
            const flow = JSON.parse(fs.readFileSync(path.join(root, 'examples', f), 'utf8'));
            flow.should.be.an.Array();
            for (const n of flow) known.has(n.type).should.be.true(`${f}: unknown type ${n.type}`);
            JSON.stringify(flow).should.not.match(/fam_[A-Za-z0-9]{8,}/);
        }
    });

    it('marks the outbound call node as a real-call action', function () {
        const html = fs.readFileSync(path.join(root, 'nodes/famulor-outbound-call.html'), 'utf8');
        html.should.match(/real phone call/i);
        html.should.match(/confirm: \{ value: false \}/);
    });
});
