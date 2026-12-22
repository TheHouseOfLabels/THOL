import type { Config } from "jest";

const config: Config = {
  moduleFileExtensions: ["js", "json", "ts"],
  rootDir: ".",
  testRegex: "test/.*\\.(spec|e2e-spec)\\.ts$",
  transform: {
    "^.+\\.(t|j)s$": [
      "ts-jest",
      {
        tsconfig: "<rootDir>/tsconfig.json",
      },
    ],
  },
  testEnvironment: "node",
  moduleNameMapper: {
    "^@thol/contracts$": "<rootDir>/../packages/contracts/src/index.ts",
  },
  testTimeout: 120000,
};

export default config;

