import type { Config } from 'jest';
import { pathsToModuleNameMapper } from 'ts-jest';
import ts from 'typescript';

// Path aliases (e.g. the ones added by `nest g library`) live in tsconfig.json,
// so they are read from there instead of being duplicated here.
const { config: tsconfig } = ts.readConfigFile(
  './tsconfig.json',
  ts.sys.readFile,
);
const paths = tsconfig?.compilerOptions?.paths ?? {};

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  // NestJS 12 publishes ESM-only packages ("type": "module" in @nestjs/*), so
  // the suite has to run as ES modules: ts-jest emits ESM and Jest treats .ts
  // as ESM. Requiring those packages from CommonJS fails at load time.
  extensionsToTreatAsEsm: ['.ts'],
  setupFiles: ['<rootDir>/test/setup/globals.ts'],
  transform: {
    // `useESM` only switches ts-jest's wrapper; the emitted module format comes
    // from the TypeScript config, and the app's tsconfig targets NodeNext in a
    // CommonJS package. Tests need real ESM output, hence the override here.
    '^.+\\.(t|j)s$': [
      'ts-jest',
      {
        useESM: true,
        tsconfig: {
          module: 'ESNext',
          moduleResolution: 'Bundler',
          verbatimModuleSyntax: false,
        },
      },
    ],
  },
  moduleNameMapper: {
    // Source files import each other with Node's ESM `./x.js` specifiers while
    // ts-jest compiles the .ts sources on the fly; dropping the extension lets
    // Jest pick the right file from moduleFileExtensions.
    '^(\\.{1,2}/.*)\\.js$': '$1',
    ...pathsToModuleNameMapper(paths, { prefix: '<rootDir>/' }),
  },
  collectCoverageFrom: [
    'src/**/*.(t|j)s',
    'libs/**/*.(t|j)s',
    'apps/**/*.(t|j)s',
  ],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
};

export default config;
