const axios = require('axios');
const { HEADERS, APP_ID, DeviceTypes } = require('./constants');

class BestwayApi {
  constructor(apiUrl, username, password) {
    this.apiUrl = apiUrl;
    this.username = username;
    this.password = password;
    this.userToken = null;
    this.userId = null;
    this.devices = {};
    this.stateCache = {};
  }

  async login() {
    try {
      const response = await axios.post(`${this.apiUrl}/app/login`, {
        username: this.username,
        password: this.password,
        lang: 'en',
      }, {
        headers: HEADERS,
      });

      this.userId = response.data.uid;
      this.userToken = response.data.token;
      this.tokenExpiry = response.data.expire_at;
      return true;
    } catch (error) {
      console.error('Login failed:', error.response ? error.response.data : error.message);
      throw new Error('Failed to login to Bestway API');
    }
  }

  getHeaders() {
    return {
      ...HEADERS,
      'X-Gizwits-User-token': this.userToken,
    };
  }

  async getDevices() {
    if (!this.userToken) await this.login();

    try {
      const response = await axios.get(`${this.apiUrl}/app/bindings`, {
        headers: this.getHeaders(),
      });

      const devices = response.data.devices || [];
      this.devices = {};

      return devices.map(d => {
        const device = {
          did: d.did,
          product_name: d.product_name,
          dev_alias: d.dev_alias,
          is_online: d.is_online,
          type: this.getDeviceType(d.product_name)
        };
        this.devices[d.did] = device;
        return device;
      });
    } catch (error) {
      if (this.isAuthError(error)) {
        await this.login();
        return this.getDevices();
      }
      throw error;
    }
  }

  getDeviceType(productName) {
    if (productName === 'Airjet') return DeviceTypes.AIRJET_SPA;
    if (productName === 'Airjet_V01') return DeviceTypes.AIRJET_V01_SPA;
    if (productName === 'Hydrojet') return DeviceTypes.HYDROJET_SPA;
    if (productName === 'Hydrojet_Pro') return DeviceTypes.HYDROJET_PRO_SPA;
    if (productName === '泳池过滤器') return DeviceTypes.POOL_FILTER;
    return DeviceTypes.UNKNOWN;
  }

  async getDeviceState(deviceId) {
    if (!this.userToken) await this.login();

    try {
      const response = await axios.get(`${this.apiUrl}/app/devdata/${deviceId}/latest`, {
        headers: this.getHeaders(),
      });

      const data = response.data;
      const apiTimestamp = data.updated_at;

      // Check cache validity (optimistic updates)
      // When we send a command, we update the local cache with a new timestamp.
      // If the API returns a state with an older timestamp (due to cloud latency),
      // we prefer our newer local state to prevent the UI from temporarily reverting.
      if (this.stateCache[deviceId] && this.stateCache[deviceId].timestamp > apiTimestamp) {
        return this.stateCache[deviceId].attrs;
      }

      // Update cache
      this.stateCache[deviceId] = {
        timestamp: apiTimestamp,
        attrs: data.attr
      };

      return data.attr;
    } catch (error) {
      if (this.isAuthError(error)) {
        await this.login();
        return this.getDeviceState(deviceId);
      }
      // If 404/500 or offline, might return null or throw
      throw error;
    }
  }

  async sendCommand(deviceId, attrs) {
    if (!this.userToken) await this.login();

    try {
      await axios.post(`${this.apiUrl}/app/control/${deviceId}`, {
        attrs: attrs
      }, {
        headers: this.getHeaders(),
      });

      // Optimistic update
      const now = Math.floor(Date.now() / 1000);
      if (!this.stateCache[deviceId]) {
        this.stateCache[deviceId] = { timestamp: 0, attrs: {} };
      }

      this.stateCache[deviceId].timestamp = now;
      Object.assign(this.stateCache[deviceId].attrs, attrs);

    } catch (error) {
      if (this.isAuthError(error)) {
        await this.login();
        return this.sendCommand(deviceId, attrs);
      }
      throw error;
    }
  }

  isAuthError(error) {
    // Check for specific error codes: 9004 (Token Invalid)
    if (error.response && error.response.data && error.response.data.error_code === 9004) {
      return true;
    }
    return false;
  }
}

module.exports = BestwayApi;
