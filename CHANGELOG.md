# Changes

## 0.1.1

- Restrict CLI paths to the current project. Move external or symlinked locale folders inside the project before upgrading.
- Reject oversized model responses, unsafe control characters and oversized direct batches.
- Detect dictionary changes during a translation request and stop before replacing manual work.
- Pin direct dependencies, add security guidance and extend integration tests.

## 0.1.0

Initial React and Vite release with extraction, model translation, JSON dictionaries and local lookups.
