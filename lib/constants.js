module.exports = {
  PLATFORM_NAME: 'Bestway',
  PLUGIN_NAME: 'homebridge-bestway',
  API_URL_EU: 'https://euapi.gizwits.com',
  API_URL_US: 'https://usapi.gizwits.com',
  APP_ID: '98754e684ec045528b073876c34c7348',
  HEADERS: {
    'Content-type': 'application/json; charset=UTF-8',
    'X-Gizwits-Application-Id': '98754e684ec045528b073876c34c7348',
  },
  DeviceTypes: {
    AIRJET_SPA: 'Airjet',
    AIRJET_V01_SPA: 'Airjet V01',
    HYDROJET_SPA: 'Hydrojet',
    HYDROJET_PRO_SPA: 'Hydrojet Pro',
    POOL_FILTER: 'Pool Filter',
    UNKNOWN: 'Unknown'
  }
};
