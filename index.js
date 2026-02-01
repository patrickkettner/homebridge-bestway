const { BestwayPlatform } = require('./lib/platform');
const { PLATFORM_NAME, PLUGIN_NAME } = require('./lib/constants');

module.exports = (api) => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, BestwayPlatform);
  console.log('Homebridge-Bestway: Platform registered.');
};
