module.exports = {
  preset: 'react-native',
  // Tests must also run in CI/environments without a Watchman daemon.
  watchman: false,
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(?:-community)?|@react-navigation|react-native-safe-area-context|react-native-screens)/)'],
  setupFilesAfterEnv: ['<rootDir>/tests/jest.setup.js'],
};
