const Resolver = require('@forge/resolver').default;

const resolver = new Resolver();

resolver.define('health', async () => ({ ready: false, ideas: 0, model: 'bge-small-en-v1.5 (8-bit)' }));

exports.handler = resolver.getDefinitions();
