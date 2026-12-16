'use strict';

const assert = require('node:assert/strict');

const root = require('../package.json');
const frontend = require('../frontend/package.json');
const mobile = require('../mobile/package.json');
const rootLock = require('../package-lock.json');
const frontendLock = require('../frontend/package-lock.json');
const mobileLock = require('../mobile/package-lock.json');
const mobileConfig = require('../mobile/app.json');

// The platform (server + web) and the mobile app are versioned separately.
function checkVersions(label, expected, entries) {
  assert.match(expected, /^\d+\.\d+\.\d+$/, `${label} version must use numeric nn.nn.nn format only`);
  for (const [name, version] of entries) assert.equal(version, expected, `${name} must match the ${label} version ${expected}`);
}
checkVersions('platform', root.version, [
  ['frontend/package.json', frontend.version],
  ['package-lock.json', rootLock.version],
  ['package-lock.json root', rootLock.packages[''].version],
  ['frontend/package-lock.json', frontendLock.version],
  ['frontend/package-lock.json root', frontendLock.packages[''].version],
]);
checkVersions('mobile', mobile.version, [
  ['mobile/app.json', mobileConfig.expo.version],
  ['mobile/package-lock.json', mobileLock.version],
  ['mobile/package-lock.json root', mobileLock.packages[''].version],
]);
const originalApiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
try {
  process.env.EXPO_PUBLIC_API_BASE_URL = 'https://172.17.121.200:8443';
  const uatConfig = require('../mobile/app.config.js')({ config: { ...mobileConfig.expo } });
  assert.equal(uatConfig.version, mobile.version, 'UAT APK version must match mobile/package.json');
} finally {
  if (originalApiBaseUrl === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
  else process.env.EXPO_PUBLIC_API_BASE_URL = originalApiBaseUrl;
}

console.log(`Versions are consistent: platform ${root.version}, mobile ${mobile.version}.`);
