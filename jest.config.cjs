module.exports = {
  testEnvironment: 'jsdom',
  testTimeout: 20000,
  testMatch: ['<rootDir>/test/frontend/*.test.jsx'],
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  collectCoverageFrom: ['src/{App,Modal,NoteEditor}.jsx', 'src/api.js'],
  coverageDirectory: 'coverage/frontend',
  coverageReporters: ['lcov', 'text'],
};
