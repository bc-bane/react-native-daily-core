function loadConfigPlugins() {
  try {
    return require('@expo/config-plugins');
  } catch (error) {
    return require(require.resolve('@expo/config-plugins', {paths: [process.cwd()]}));
  }
}

const {
  withInfoPlist,
  withAndroidManifest,
  withDangerousMod,
  withEntitlementsPlist,
  withPodfile,
  withXcodeProject,
  createRunOncePlugin,
} = loadConfigPlugins();

const {
  applyEntitlements,
  applyInfoPlist,
  ensureExtensionTarget,
  podfileWithExtension,
  screenShareIdentity,
  writeExtensionFiles,
} = require('./scripts/ios-screen-share');

function pluginOptions(config) {
  return (config && config._internal && config._internal.pluginOptions) || {};
}

function withDailyIos(config, options) {
  return withInfoPlist(config, config => {
    config.modResults.NSCameraUsageDescription =
      config.modResults.NSCameraUsageDescription ||
      'Daily needs camera access for video calls';
    config.modResults.NSMicrophoneUsageDescription =
      config.modResults.NSMicrophoneUsageDescription ||
      'Daily needs microphone access for video calls';
    const modes = new Set(config.modResults.UIBackgroundModes || []);
    modes.delete('voip');
    modes.add('audio');
    if (options.enableSystemCall) {
      modes.add('voip');
    }
    config.modResults.UIBackgroundModes = Array.from(modes);
    config.modResults.DailySystemCallEnabled = Boolean(options.enableSystemCall);
    return config;
  });
}

function withDailyAndroid(config, options) {
  return withAndroidManifest(config, config => {
    const manifest = config.modResults.manifest;
    const permissions = [
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_CAMERA',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
      'android.permission.POST_NOTIFICATIONS',
    ];
    if (options.enableSystemCall) {
      permissions.push(
        'android.permission.MANAGE_OWN_CALLS',
        'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
      );
    }
    manifest['uses-permission'] = manifest['uses-permission'] || [];
    for (const permission of permissions) {
      const exists = manifest['uses-permission'].some(
        entry => entry.$['android:name'] === permission,
      );
      if (!exists) {
        manifest['uses-permission'].push({$: {'android:name': permission}});
      }
    }
    if (!options.enableSystemCall) {
      manifest['uses-permission'] = manifest['uses-permission'].filter(entry => {
        const name = entry.$['android:name'];
        return name !== 'android.permission.MANAGE_OWN_CALLS' &&
          name !== 'android.permission.FOREGROUND_SERVICE_PHONE_CALL';
      });
    }
    const application = manifest.application && manifest.application[0];
    if (application) {
      application['meta-data'] = application['meta-data'] || [];
      application['meta-data'] = application['meta-data'].filter(
        entry => entry.$['android:name'] !== 'DailySystemCallEnabled',
      );
      application['meta-data'].push({
        $: {
          'android:name': 'DailySystemCallEnabled',
          'android:value': options.enableSystemCall ? 'true' : 'false',
        },
      });
      application.service = application.service || [];
      application.service = application.service.filter(entry => {
        const name = entry.$['android:name'];
        return name !== 'com.daily.reactlibrary.TelecomCallService' &&
          name !== 'com.daily.reactlibrary.DailyTransactionalConnectionService';
      });
      if (options.enableSystemCall) {
        application.service.push({
          $: {
            'android:name': 'com.daily.reactlibrary.TelecomCallService',
            'android:exported': 'false',
            'android:foregroundServiceType': 'phoneCall|camera|microphone',
          },
        });
        application.service.push({
          $: {
            'android:name': 'com.daily.reactlibrary.DailyTransactionalConnectionService',
            'android:exported': 'true',
            'android:permission': 'android.permission.BIND_TELECOM_CONNECTION_SERVICE',
          },
          'intent-filter': [
            {
              action: [{$: {'android:name': 'android.telecom.ConnectionService'}}],
            },
          ],
        });
      }
    }
    return config;
  });
}

function withScreenShare(config, options) {
  if (!options.enableScreenShare) {
    return config;
  }
  const bundleId = config.ios && config.ios.bundleIdentifier;
  const identity = screenShareIdentity(bundleId, options);
  config = withInfoPlist(config, config => {
    applyInfoPlist(config.modResults, identity);
    return config;
  });
  config = withEntitlementsPlist(config, config => {
    applyEntitlements(config.modResults, identity);
    return config;
  });
  config = withDangerousMod(config, [
    'ios',
    config => {
      writeExtensionFiles(config.modRequest.platformProjectRoot, identity);
      return config;
    },
  ]);
  config = withXcodeProject(config, config => {
    ensureExtensionTarget(config.modResults, identity);
    return config;
  });
  config = withPodfile(config, config => {
    config.modResults.contents = podfileWithExtension(config.modResults.contents);
    return config;
  });
  return config;
}

const withDailyCallClient = (config, options = {}) => {
  const resolved = {
    enableScreenShare: Boolean(options.enableScreenShare),
    enableSystemCall: Boolean(options.enableSystemCall),
    appGroup: options.appGroup,
  };
  return withScreenShare(withDailyAndroid(withDailyIos(config, resolved), resolved), resolved);
};

module.exports = createRunOncePlugin(withDailyCallClient, 'react-native-daily-core');
module.exports.withDailyCallClient = withDailyCallClient;
