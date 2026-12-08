const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const plist = require('plist');
const {
  applyEntitlements,
  podfileWithExtension,
  screenShareIdentity,
  writeExtensionFiles,
} = require('./ios-screen-share');

test('screen share identity accepts build-setting bundle ids and a custom app group', () => {
  const identity = screenShareIdentity('$(PRODUCT_BUNDLE_IDENTIFIER)', {
    appGroup: 'group.example.custom',
  });
  assert.equal(identity.appGroup, 'group.example.custom');
  assert.equal(identity.extensionBundleId, '$(PRODUCT_BUNDLE_IDENTIFIER).ScreenCaptureExtension');
});

test('the Podfile snippet is idempotent', () => {
  const once = podfileWithExtension("target 'App' do\nend\n");
  const twice = podfileWithExtension(once);
  assert.equal(once, twice);
  assert.equal(once.split("target 'DailyScreenCaptureExtension'").length - 1, 1);
});

test('an existing Daily sample handler is not overwritten, and plists round-trip', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-screen-'));
  const identity = screenShareIdentity('com.example.app');
  const directory = path.join(root, identity.targetName);
  fs.mkdirSync(directory, {recursive: true});
  const handler = 'import DailySystemBroadcast\nclass SampleHandler: DailyBroadcastSampleHandler {}\n';
  fs.writeFileSync(path.join(directory, 'SampleHandler.swift'), handler);
  writeExtensionFiles(root, identity);
  assert.equal(fs.readFileSync(path.join(directory, 'SampleHandler.swift'), 'utf8'), handler);
  const info = plist.parse(
    fs.readFileSync(path.join(directory, `${identity.targetName}-Info.plist`), 'utf8'),
  );
  assert.equal(info.NSExtension.NSExtensionPointIdentifier, 'com.apple.broadcast-services-upload');
  const entitlements = plist.parse(
    fs.readFileSync(path.join(directory, `${identity.targetName}.entitlements`), 'utf8'),
  );
  assert.deepEqual(entitlements['com.apple.security.application-groups'], ['group.com.example.app']);
});

test('app group entitlements merge instead of replacing', () => {
  const merged = applyEntitlements(
    {'com.apple.security.application-groups': ['group.existing']},
    screenShareIdentity('com.example.app'),
  );
  assert.deepEqual(merged['com.apple.security.application-groups'], [
    'group.existing',
    'group.com.example.app',
  ]);
});
