#!/usr/bin/env node

const {setupIosScreenShare} = require('./ios-screen-share');

function main() {
  const args = process.argv.slice(2).filter(arg => arg !== 'setup-ios-screen-share');
  let appGroup;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--app-group') {
      appGroup = args[index + 1];
      index += 1;
      continue;
    }
    console.error('Usage: npx react-native-daily-core setup-ios-screen-share [--app-group group.id]');
    process.exit(1);
  }
  const identity = setupIosScreenShare(process.cwd(), {appGroup});
  console.log(`Added ${identity.targetName} (${identity.extensionBundleId}).`);
  console.log(`App Group: ${identity.appGroup}`);
  console.log('Run `cd ios && pod install`, then confirm that App Group exists for this bundle id in Signing & Capabilities.');
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
