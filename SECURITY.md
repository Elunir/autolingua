# Security policy

Security fixes target the latest published release. Update to the latest patch in the current minor line and review the changelog before deploying.

## Reporting a problem

Use [GitHub private reporting](https://github.com/Elunir/autolingua/security/advisories/new) when available. Otherwise open a GitHub issue requesting a private contact without sharing sensitive details. Include the affected version, a minimal synthetic reproduction and observed impact in the private report. Keep credentials, customer content and private catalogs out of reports.

## Data and permissions

- The browser runtime performs string lookups. It requires no API key. Treat bundled dictionaries as public and render translations as text.
- The Vite transform reads source code. Extraction scans JSX and TSX and writes a catalog. Review that catalog for sensitive literals before using a model.
- Only the translation command uses provider credentials. It sends reviewed labels, language codes, the model and translation instructions to the configured endpoint. The optional key goes in the Authorization header. Redirects are rejected. HTTP is supported only on loopback.
- Run the CLI from a trusted checkout with dedicated input and output directories. Keep keys in a secret store, outside client bundles. Never expose secrets to pull requests from untrusted contributors. The CLI rejects linked path components but is not a sandbox against simultaneous filesystem changes.
- Use provider-side spend controls. Daily batch counters are local to the working directory. Protect the usage file and avoid concurrent edits.
- Never share a mutable dictionary across simultaneous server requests for different users.
