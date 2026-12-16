module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.test.ts',
    '!src/server.ts',
    '!src/mongoStore.ts',
    '!src/channels.ts',
    '!src/testing.ts',
    '!src/consumers.ts'
  ]
};
