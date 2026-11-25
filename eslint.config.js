const typescriptParser = require('@typescript-eslint/parser');
const typescriptPlugin = require('@typescript-eslint/eslint-plugin');

module.exports = [
    {
        ignores: ['node_modules/**', 'out/**', 'dist/**', '.vscode-test/**']
    },
    {
        files: ['src/**/*.ts'],
        languageOptions: {
            parser: typescriptParser,
            parserOptions: {
                ecmaVersion: 2015,
                sourceType: 'module'
            }
        },
        plugins: {
            '@typescript-eslint': typescriptPlugin
        },
        rules: {
            '@typescript-eslint/naming-convention': 'warn',
            curly: 'warn',
            eqeqeq: 'warn',
            semi: 'warn'
        }
    }
];
