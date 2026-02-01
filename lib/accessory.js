const { DeviceTypes } = require('./constants');

class BestwayAccessory {
  constructor(platform, accessory, device) {
    this.platform = platform;
    this.accessory = accessory;
    this.device = device;
    this.client = platform.client;
    this.log = platform.log;

    this.Service = platform.api.hap.Service;
    this.Characteristic = platform.api.hap.Characteristic;

    // device info
    this.accessory.getService(this.Service.AccessoryInformation)
      .setCharacteristic(this.Characteristic.Manufacturer, 'Bestway')
      .setCharacteristic(this.Characteristic.Model, device.product_name || 'Spa')
      .setCharacteristic(this.Characteristic.SerialNumber, device.did);

    // Setup services based on device type
    this.setupThermostat();
    this.setupFilter();

    // Bubble setup differs by model
    if ([DeviceTypes.AIRJET_V01_SPA, DeviceTypes.HYDROJET_SPA, DeviceTypes.HYDROJET_PRO_SPA].includes(device.type)) {
      this.setupBubblesFan();
    } else {
      this.setupBubblesSwitch();
    }

    // Start polling
    this.poll();
    setInterval(() => this.poll(), 30000); // Poll every 30s
  }

  async poll() {
    try {
      const attrs = await this.client.getDeviceState(this.device.did);
      this.updateState(attrs);
    } catch (error) {
      this.log.debug('Poll failed:', error.message);
    }
  }

  updateState(attrs) {
    if (!attrs) return;



    // Thermostat
    const tempNow = parseInt(attrs.temp_now || attrs.Tnow || 0);
    const tempSet = parseInt(attrs.temp_set || attrs.Tset || 0);
    // Heat power: 0=Off, 1=On (Airjet), 3=On (Hydrojet)
    const heatPower = attrs.heat_power || attrs.heat || 0;
    const isHeating = heatPower > 0;

    const thermostatService = this.accessory.getService(this.Service.Thermostat);
    if (thermostatService) {
      // The Gizwitz API returns `Tunit`: 0=Fahrenheit, 1=Celsius
      // THe HomeKit API requires Celsius
      const isFahrenheit = (attrs.Tunit === 0 || attrs.temp_set_unit === '华氏');

      const toCelsius = (val) => {
        const c = isFahrenheit ? (val - 32) * 5 / 9 : val;
        return Math.round(c * 10) / 10;
      };

      const currentC = toCelsius(tempNow);
      const targetC = toCelsius(tempSet);

      if (tempNow !== 0) {
        thermostatService.updateCharacteristic(this.Characteristic.CurrentTemperature, currentC);
      }
      thermostatService.updateCharacteristic(this.Characteristic.TargetTemperature, targetC);
      thermostatService.updateCharacteristic(this.Characteristic.CurrentHeatingCoolingState, isHeating ? 1 : 0);
      thermostatService.updateCharacteristic(this.Characteristic.TargetHeatingCoolingState, isHeating ? 1 : 0);

      // Update display units
      thermostatService.updateCharacteristic(this.Characteristic.TemperatureDisplayUnits, isFahrenheit ? 1 : 0);
    }

    // Filter (exposed as a switch)
    const filterPower = attrs.filter_power || attrs.filter || 0;
    const filterService = this.accessory.getService('Filter');
    if (filterService) {
      filterService.updateCharacteristic(this.Characteristic.On, !!filterPower);
    }


    // Bubbles
    // Fan Service (Multi-speed bubbles)
    const wavePower = attrs.wave_power || attrs.wave || 0;
    const fanService = this.accessory.getService(this.Service.Fan);
    if (fanService) {
      fanService.updateCharacteristic(this.Characteristic.On, wavePower > 0);

      // Bestway API: 50/51=Medium, 100=High
      let speed = 0;
      if (wavePower >= 100) speed = 100;
      else if (wavePower >= 40) speed = 50;

      fanService.updateCharacteristic(this.Characteristic.RotationSpeed, speed);
    }

    // Switch Service (Single-speed Fallback bubbles)
    const bubbleSwitch = this.accessory.getService('Bubbles');
    if (bubbleSwitch) {
      bubbleSwitch.updateCharacteristic(this.Characteristic.On, !!wavePower);
    }
  }

  setupThermostat() {
    const service = this.accessory.getService(this.Service.Thermostat) || this.accessory.addService(this.Service.Thermostat);

    // Set props for CurrentTemperature to ensure it accepts our range
    service.getCharacteristic(this.Characteristic.CurrentTemperature)
      .setProps({
        minValue: -30,
        maxValue: 100,
        minStep: 0.1
      });

    // Ensure TargetHeatingCoolingState is configured correctly

    service.getCharacteristic(this.Characteristic.TargetHeatingCoolingState)
      .setProps({
        validValues: [
          0, // OFF
          1  // HEAT
        ],
        maxValue: 1,
        minValue: 0

      })
      .onSet(async (value) => {
        // Hardware supports Off (0) or Heat (1)
        const shouldHeat = value !== 0; // 0=OFF, 1=HEAT
        this.log.debug(`[Thermostat] Setting TargetHeatingCoolingState to ${value} (Heat: ${shouldHeat})`);
        if ([DeviceTypes.HYDROJET_SPA, DeviceTypes.HYDROJET_PRO_SPA, DeviceTypes.AIRJET_V01_SPA].includes(this.device.type)) {
          // Hydrojet/V01: heat=3 (On), heat=0 (Off)
          await this.client.sendCommand(this.device.did, { heat: shouldHeat ? 3 : 0 });
        } else {
          // Airjet: heat_power=1 (On), heat_power=0 (Off)
          await this.client.sendCommand(this.device.did, { heat_power: shouldHeat ? 1 : 0 });
        }
        // Specific update required for optimistic state
        this.poll();
      });

    // We need to figure out what the min/max temps are for this spa.
    // HomeKit always needs Celsius internally, so if the user set their region to 'US' (implying F input),
    // we need to convert those values before passing them along.
    let minTemp, maxTemp;
    const isUsRegion = this.platform.config.region === 'US';

    if (isUsRegion) {
      // Config is in F, must convert to C for HomeKit props
      const minF = this.platform.config.minTempF || 68;
      const maxF = this.platform.config.maxTempF || 104;
      minTemp = Math.round((minF - 32) * 5 / 9);
      maxTemp = Math.round((maxF - 32) * 5 / 9);
    } else {
      // Config is in C
      minTemp = this.platform.config.minTempC || 20;
      maxTemp = this.platform.config.maxTempC || 40;
    }

    this.log.info(`[Thermostat Debug] Calculated minTemp: ${minTemp}, maxTemp: ${maxTemp}`);

    // Fallback/Legacy check
    if (!this.platform.config.minTempC && !this.platform.config.minTempF && this.platform.config.minTemp) {
      minTemp = this.platform.config.minTemp;
    }
    if (!this.platform.config.maxTempC && !this.platform.config.maxTempF && this.platform.config.maxTemp) {
      maxTemp = this.platform.config.maxTemp;
    }

    service.getCharacteristic(this.Characteristic.TargetTemperature)
      .setProps({
        minValue: minTemp,
        maxValue: maxTemp,
        minStep: 0.5
      });

    // Enforce initial value is within bounds
    const currentTarget = service.getCharacteristic(this.Characteristic.TargetTemperature).value;
    if (currentTarget < minTemp) {
      this.log.warn(`[Thermostat Debug] Current TargetTemp ${currentTarget} is below min ${minTemp}. Updating to ${minTemp}.`);
      service.updateCharacteristic(this.Characteristic.TargetTemperature, minTemp);
    }

    service.getCharacteristic(this.Characteristic.TargetTemperature)
      .onSet(async (value) => {
        // Convert HomeKit Celsius to device unit if necessary
        const currentAttrs = this.platform.client.stateCache[this.device.did]?.attrs || {};
        const isFahrenheit = (currentAttrs.Tunit === 0 || currentAttrs.temp_set_unit === '华氏');

        let targetVal = parseInt(value);
        if (isFahrenheit) {
          targetVal = Math.round((value * 9 / 5) + 32);
        }

        if ([DeviceTypes.HYDROJET_SPA, DeviceTypes.HYDROJET_PRO_SPA, DeviceTypes.AIRJET_V01_SPA].includes(this.device.type)) {
          await this.client.sendCommand(this.device.did, { Tset: targetVal });
        } else {
          await this.client.sendCommand(this.device.did, { temp_set: targetVal });
        }
        this.poll();
      });
  }

  setupFilter() {
    const service = this.accessory.getService('Filter') || this.accessory.addService(this.Service.Switch, 'Filter', 'filter');

    service.getCharacteristic(this.Characteristic.On)
      .onSet(async (value) => {
        if ([DeviceTypes.HYDROJET_SPA, DeviceTypes.HYDROJET_PRO_SPA, DeviceTypes.AIRJET_V01_SPA].includes(this.device.type)) {
          // Hydrojet/V01 uses 'filter'=2 for ON
          await this.client.sendCommand(this.device.did, { filter: value ? 2 : 0 });
        } else {
          // Standard Airjet
          await this.client.sendCommand(this.device.did, { filter_power: value ? 1 : 0 });
        }
        this.poll();
      });
  }

  setupBubblesSwitch() {
    const service = this.accessory.getService('Bubbles') || this.accessory.addService(this.Service.Switch, 'Bubbles', 'bubbles');

    service.getCharacteristic(this.Characteristic.On)
      .onSet(async (value) => {
        await this.client.sendCommand(this.device.did, { wave_power: value ? 1 : 0 });
        this.poll();
      });
  }

  setupBubblesFan() {
    const service = this.accessory.getService(this.Service.Fan) || this.accessory.addService(this.Service.Fan, 'Bubbles', 'bubbles');

    service.getCharacteristic(this.Characteristic.On)
      .onSet(async (value) => {
        if (!value) {
          await this.client.sendCommand(this.device.did, { wave: 0 });
        } else {
          // Default to Max Intensity (100)
          await this.client.sendCommand(this.device.did, { wave: 100 });
        }
        this.poll();
      });

    service.getCharacteristic(this.Characteristic.RotationSpeed)
      .setProps({
        minValue: 0,
        maxValue: 100,
        minStep: 50 // 0, 50, 100
      })
      .onSet(async (value) => {
        let apiValue = 0;
        if (value >= 90) apiValue = 100; // High
        else if (value >= 10) apiValue = 50; // Medium

        if (this.device.type === DeviceTypes.HYDROJET_SPA || this.device.type === DeviceTypes.HYDROJET_PRO_SPA) {
          if (value >= 90) apiValue = 100;
          else if (value >= 10) apiValue = 40;
        }

        await this.client.sendCommand(this.device.did, { wave: apiValue });
        this.poll();
      });
  }
}

module.exports = { BestwayAccessory };
