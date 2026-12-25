export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      ["feat", "fix", "docs", "refactor", "chore", "ci", "test", "build", "revert"],
    ],
    "subject-case": [2, "never", ["upper-case"]],
    "header-max-length": [2, "always", 100],
    "body-max-line-length": [2, "always", Number.POSITIVE_INFINITY],
  },
};
