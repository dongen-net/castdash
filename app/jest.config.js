module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  modulePathIgnorePatterns: ['<rootDir>/.homeybuild/'],
  moduleNameMapper: {
    '^homey$': '<rootDir>/tests/__mocks__/homey.ts',
    '^homey-api$': '<rootDir>/tests/__mocks__/homey-api.ts',
  },
  collectCoverageFrom: ['lib/**/*.ts'],
  transform: {
    '^.+\\.ts$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' }, module: { type: 'commonjs' } }],
  },
};
