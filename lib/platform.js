const { API_URL_EU, API_URL_US, PLUGIN_NAME, PLATFORM_NAME } = require('./constants');
const BestwayApi = require('./api');
const { BestwayAccessory } = require('./accessory');

class BestwayPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config;
    this.api = api;
    this.accessories = [];

    if (!config || !config.email || !config.password) {
      this.log.error('email and password required to be added in config.json');
      return;
    }

    const apiUrl = config.api_url || (config.region === 'US' ? API_URL_US : API_URL_EU);

    this.client = new BestwayApi(
      apiUrl,
      config.email,
      config.password
    );

    this.api.on('didFinishLaunching', () => {
      this.discoverDevices();
    });
  }

  configureAccessory(accessory) {
    this.accessories.push(accessory);
  }

  async discoverDevices() {
    try {
      this.log.info('Discovering devices...');
      const devices = await this.client.getDevices();

      // Loop through discovered devices
      for (const device of devices) {
        const uuid = this.api.hap.uuid.generate(device.did);
        const existingAccessory = this.accessories.find(accessory => accessory.UUID === uuid);

        if (existingAccessory) {
          this.log.info('Restoring existing accessory from cache:', existingAccessory.displayName);
          new BestwayAccessory(this, existingAccessory, device);
        } else {
          this.log.info('Adding new accessory:', device.dev_alias);
          const accessory = new this.api.platformAccessory(device.dev_alias || device.product_name, uuid);
          accessory.context.device = device;
          new BestwayAccessory(this, accessory, device);
          this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        }
      }
    } catch (error) {
      this.log.error('Failed to discover devices:', error.message);
    }
  }
}

module.exports = { BestwayPlatform };
